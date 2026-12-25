// Horizontal chip rows for the add expense / income sheet: payment method and account.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowLeftRight, ArrowUpDown, Banknote, Check, CreditCard, Plus, QrCode, SlidersHorizontal, Trash2, Wallet, X } from 'lucide-react';
import { cx } from '@/components/ui';
import { PAYMENT_CHIPS } from '@/lib/moneyForm';
import { applyOrder } from '@/lib/order';

const PAY_ICON: Record<string, typeof Banknote> = { Cash: Banknote, QR: QrCode, Card: CreditCard, Bank: ArrowLeftRight };

export function PillChip({
  active,
  onClick,
  onLongPress,
  children,
  label,
}: {
  active?: boolean;
  onClick: () => void;
  /** Long-press (≈500ms without moving), e.g. to rename or remove a custom chip. */
  onLongPress?: () => void;
  children: ReactNode;
  label?: string;
}) {
  const timer = useRef<number | undefined>(undefined);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const clear = () => {
    window.clearTimeout(timer.current);
    start.current = null;
  };
  const press = onLongPress
    ? {
        onPointerDown: (e: React.PointerEvent) => {
          fired.current = false;
          start.current = { x: e.clientX, y: e.clientY };
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => {
            fired.current = true;
            navigator.vibrate?.(15);
            onLongPress();
          }, 500);
        },
        onPointerMove: (e: React.PointerEvent) => {
          const s = start.current;
          if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) clear();
        },
        onPointerUp: clear,
        onPointerLeave: clear,
        onPointerCancel: clear,
        onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
      }
    : {};
  return (
    <button
      type="button"
      {...press}
      onClick={() => {
        if (fired.current) {
          fired.current = false;
          return;
        }
        onClick();
      }}
      aria-pressed={active}
      aria-label={label}
      aria-description={onLongPress ? 'Long-press to rename or remove' : undefined}
      className={cx(
        'inline-flex h-10 shrink-0 select-none items-center gap-1.5 rounded-full px-4 text-[15px] font-medium transition-[background-color,color,transform] [-webkit-touch-callout:none] active:opacity-60',
        active ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2',
      )}
    >
      {children}
    </button>
  );
}

/** "Add a name" inline box shown in place of a chip row (also used to rename, with a remove button). */
function NameBox({
  placeholder,
  initial = '',
  onAdd,
  onCancel,
  onRemove,
}: {
  placeholder: string;
  initial?: string;
  onAdd: (name: string) => void;
  onCancel: () => void;
  onRemove?: () => void;
}) {
  const [v, setV] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => ref.current?.focus(), []);
  const done = () => (v.trim() ? onAdd(v.trim()) : onCancel());
  return (
    <div className="flex items-center gap-2">
      <input
        ref={ref}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            done();
          } else if (e.key === 'Escape') {
            e.stopPropagation();
            onCancel();
          }
        }}
        placeholder={placeholder}
        aria-label={placeholder}
        autoComplete="off"
        className="h-10 min-w-0 flex-1 rounded-full bg-muted px-4 text-base outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-accent/30"
      />
      <button type="button" onClick={done} aria-label={initial ? 'Save' : 'Add'} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink active:opacity-60">
        <Check size={18} />
      </button>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${initial}`} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger active:opacity-60">
          <Trash2 size={17} />
        </button>
      )}
      <button type="button" onClick={onCancel} aria-label="Cancel" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-muted text-ink-2 active:opacity-60">
        <X size={18} />
      </button>
    </div>
  );
}

/** Built-in + saved payment chips, in the saved order. */
export function paymentList(extras: readonly string[], order?: readonly string[]): string[] {
  return applyOrder([...PAYMENT_CHIPS, ...extras], order, (p) => p.toLowerCase());
}

export const PAY_ICONS = PAY_ICON;

/** Chips wrap onto a second line rather than scrolling sideways. */
const ROW = 'flex flex-wrap gap-2';

/** Cash / QR / Card / Bank / extra saved ones / Custom. Tap the active chip again to clear it. */
export function PaymentChips({
  value,
  extras,
  onChange,
  onAddCustom,
  onRename,
  onRemove,
  order,
  onSort,
}: {
  value: string;
  extras: string[];
  onChange: (v: string) => void;
  onAddCustom: (name: string) => void;
  /** Saved chip order (names); new chips keep their natural place. */
  order?: readonly string[];
  /** Shows a "Sort" chip that opens the reorder sheet. */
  onSort?: () => void;
  /** Long-press a custom chip to rename or remove it. */
  onRename?: (from: string, to: string) => void;
  onRemove?: (name: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  if (editing != null)
    return (
      <NameBox
        placeholder="Payment name"
        initial={editing}
        onCancel={() => setEditing(null)}
        onAdd={(n) => {
          if (n !== editing) {
            onRename?.(editing, n);
            if (value.trim().toLowerCase() === editing.toLowerCase()) onChange(n);
          }
          setEditing(null);
        }}
        onRemove={() => {
          onRemove?.(editing);
          if (value.trim().toLowerCase() === editing.toLowerCase()) onChange('');
          setEditing(null);
        }}
      />
    );
  if (adding)
    return (
      <NameBox
        placeholder="Payment name, e.g. GrabPay"
        onCancel={() => setAdding(false)}
        onAdd={(n) => {
          onAddCustom(n);
          onChange(n);
          setAdding(false);
        }}
      />
    );
  const is = (p: string) => value.trim().toLowerCase() === p.toLowerCase();
  return (
    <div className={ROW} role="group" aria-label="Payment">
      {paymentList(extras, order).map((p) => {
        const Icon = PAY_ICON[p] ?? Wallet;
        return (
          <PillChip key={p} active={is(p)} onClick={() => onChange(is(p) ? '' : p)} onLongPress={onRename && !PAY_ICON[p] ? () => setEditing(p) : undefined}>
            <Icon size={16} aria-hidden="true" />
            {p}
          </PillChip>
        );
      })}
      <PillChip onClick={() => setAdding(true)}>
        <SlidersHorizontal size={16} aria-hidden="true" />
        Custom
      </PillChip>
      {onSort && (
        <PillChip label="Sort payment methods" onClick={onSort}>
          <ArrowUpDown size={16} aria-hidden="true" />
        </PillChip>
      )}
    </div>
  );
}

/** Saved accounts + "No account" + "+" to add one. */
export function AccountChips({
  value,
  accounts,
  onChange,
  onAdd,
  onRename,
  onRemove,
}: {
  value: string;
  accounts: string[];
  onChange: (v: string) => void;
  onAdd: (name: string) => void;
  /** Long-press an account chip to rename or remove it. */
  onRename?: (from: string, to: string) => void;
  onRemove?: (name: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  if (editing != null)
    return (
      <NameBox
        placeholder="Account name"
        initial={editing}
        onCancel={() => setEditing(null)}
        onAdd={(n) => {
          if (n !== editing) {
            onRename?.(editing, n);
            if (value.trim().toLowerCase() === editing.toLowerCase()) onChange(n);
          }
          setEditing(null);
        }}
        onRemove={() => {
          onRemove?.(editing);
          if (value.trim().toLowerCase() === editing.toLowerCase()) onChange('');
          setEditing(null);
        }}
      />
    );
  if (adding)
    return (
      <NameBox
        placeholder="Account name, e.g. Maybank"
        onCancel={() => setAdding(false)}
        onAdd={(n) => {
          onAdd(n);
          onChange(n);
          setAdding(false);
        }}
      />
    );
  const is = (a: string) => value.trim().toLowerCase() === a.toLowerCase();
  return (
    <div className={ROW} role="group" aria-label="Account">
      {accounts.map((a) => (
        <PillChip key={a} active={is(a)} onClick={() => onChange(is(a) ? '' : a)} onLongPress={onRename ? () => setEditing(a) : undefined}>
          <CreditCard size={16} aria-hidden="true" />
          {a}
        </PillChip>
      ))}
      <PillChip active={!value.trim()} onClick={() => onChange('')}>
        No account
      </PillChip>
      <PillChip label="Add an account" onClick={() => setAdding(true)}>
        <Plus size={17} aria-hidden="true" />
      </PillChip>
    </div>
  );
}

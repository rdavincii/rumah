// "Paid with" for food sheets: the Money entry sheet's payment chips (icons, saved custom chips,
// the shared sortable order), starting on the person's default payment when nothing is set yet.
// Drop-in for <PaymentMethodInput value onChange />: the value is the payment method name or ''.
import { ChevronDown, Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMe } from '@/app/state';
import { ArrangeSheet } from '@/components/Arrange';
import { Sheet } from '@/components/ui';
import { removeName, renameName, saveName } from '@/lib/moneyForm';
import { useListOrder } from '@/lib/order';
import { PAY_ICONS, PaymentChips, paymentList } from '@/pages/money/EntryChips';
import { useMoneyPrefs, usePaymentExtras } from '@/pages/money/prefs';

/**
 * One-line pop-up button (current method's icon + name) that opens the payment chips in a small
 * sheet. For rows that also hold the My/Home spend switch, where the full chip row doesn't fit.
 */
export function PaidWithPicker({ value, onChange, seed = true }: { value: string; onChange: (v: string) => void; seed?: boolean }) {
  const [open, setOpen] = useState(false);
  useSeedDefaultPayment(value, onChange, seed);
  const name = value.trim();
  const Icon = (name && PAY_ICONS[name]) || Wallet;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={name ? `Paid with ${name}` : 'Paid with'}
        aria-haspopup="dialog"
        className="hit-44 flex h-9 min-w-0 max-w-full items-center gap-1.5 rounded-lg bg-muted pl-2.5 pr-2 text-[15px] text-ink active:opacity-60"
      >
        <Icon size={17} strokeWidth={1.75} className="shrink-0 text-ink-2" aria-hidden />
        <span className={name ? 'min-w-0 truncate' : 'min-w-0 truncate text-ink-3'}>{name || 'Paid with'}</span>
        <ChevronDown size={15} strokeWidth={1.75} className="shrink-0 text-ink-3" aria-hidden />
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} title="Paid with">
        <PaidWithField
          seed={false}
          value={value}
          onChange={(v) => {
            onChange(v);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

/** Fill in the person's default payment once, only if the sheet opened with nothing set (clearing it later sticks). */
function useSeedDefaultPayment(value: string, onChange: (v: string) => void, enabled = true) {
  const memberId = useMe()?.id ?? '';
  const [prefs] = useMoneyPrefs(memberId);
  const seeded = useRef(!enabled);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    const def = prefs.defaultPayment?.trim();
    if (!value.trim() && def) onChange(def);
  }, [prefs.defaultPayment, value, onChange]);
}

export function PaidWithField({ value, onChange, seed = true }: { value: string; onChange: (v: string) => void; seed?: boolean }) {
  const memberId = useMe()?.id ?? '';
  const [prefs, savePrefs] = useMoneyPrefs(memberId);
  const extras = usePaymentExtras(prefs, value);
  const payOrder = useListOrder('payments');
  const [sorting, setSorting] = useState(false);
  useSeedDefaultPayment(value, onChange, seed);

  return (
    <>
      <PaymentChips
        value={value}
        extras={extras}
        order={payOrder.order}
        onSort={() => setSorting(true)}
        onChange={onChange}
        onAddCustom={(n) => savePrefs(saveName(prefs, 'payments', n))}
        onRename={(from, to) => savePrefs(renameName(prefs, 'payments', from, to))}
        onRemove={(n) => savePrefs(removeName(prefs, 'payments', n))}
      />
      {sorting && (
        <ArrangeSheet
          title="Sort payment methods"
          hint="Drag to set the order of the payment chips"
          entries={paymentList(extras, payOrder.order).map((p) => {
            const Icon = PAY_ICONS[p] ?? Wallet;
            return { key: p.toLowerCase(), label: p, icon: <Icon size={18} /> };
          })}
          order={paymentList(extras, payOrder.order).map((p) => p.toLowerCase())}
          onReorder={(ids) => payOrder.save(ids)}
          onReset={payOrder.reset}
          onClose={() => setSorting(false)}
        />
      )}
    </>
  );
}

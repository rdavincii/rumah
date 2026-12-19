// "Paid with" for food sheets: the Money entry sheet's payment chips (icons, saved custom chips,
// the shared sortable order), starting on the person's default payment when nothing is set yet.
// Drop-in for <PaymentMethodInput value onChange />: the value is the payment method name or ''.
import { Wallet } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useMe } from '@/app/state';
import { ArrangeSheet } from '@/components/Arrange';
import { removeName, renameName, saveName } from '@/lib/moneyForm';
import { useListOrder } from '@/lib/order';
import { PAY_ICONS, PaymentChips, paymentList } from '@/pages/money/EntryChips';
import { useMoneyPrefs, usePaymentExtras } from '@/pages/money/prefs';

export function PaidWithField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const memberId = useMe()?.id ?? '';
  const [prefs, savePrefs] = useMoneyPrefs(memberId);
  const extras = usePaymentExtras(prefs, value);
  const payOrder = useListOrder('payments');
  const [sorting, setSorting] = useState(false);

  // Fill in the default once, only if the sheet opened with nothing set (clearing it later sticks).
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current) return;
    seeded.current = true;
    const def = prefs.defaultPayment?.trim();
    if (!value.trim() && def) onChange(def);
  }, [prefs.defaultPayment, value, onChange]);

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

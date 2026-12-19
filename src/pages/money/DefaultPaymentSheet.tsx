// Default payment (method + account) for the person on this device. Preselected on new money
// entries and in the food "Paid with" field. Saved live in their money prefs (FoodProfiles row).
import { Wallet } from 'lucide-react';
import { useState } from 'react';
import { ArrangeSheet } from '@/components/Arrange';
import { Sheet } from '@/components/ui';
import { accountOptions, removeName, renameName, saveName, setDefaultPayment } from '@/lib/moneyForm';
import { useListOrder } from '@/lib/order';
import { AccountChips, PAY_ICONS, PaymentChips, paymentList } from './EntryChips';
import { useMoneyPrefs, usePaymentExtras, useUsedAccounts } from './prefs';

function Label({ children }: { children: string }) {
  return <h3 className="mb-2 mt-5 px-1 text-[13px] font-medium text-ink-3 first:mt-1">{children}</h3>;
}

export function DefaultPaymentSheet({ memberId, onClose }: { memberId: string; onClose: () => void }) {
  const [prefs, savePrefs] = useMoneyPrefs(memberId);
  const payment = prefs.defaultPayment ?? '';
  const account = prefs.defaultAccount ?? '';
  const extras = usePaymentExtras(prefs, payment);
  const accounts = accountOptions(prefs, useUsedAccounts(), account);
  const payOrder = useListOrder('payments');
  const [sorting, setSorting] = useState(false);

  return (
    <Sheet open onClose={onClose} title="Default payment">
      <Label>Payment</Label>
      <PaymentChips
        value={payment}
        extras={extras}
        order={payOrder.order}
        onSort={() => setSorting(true)}
        onChange={(p) => savePrefs(setDefaultPayment(prefs, p, account))}
        onAddCustom={(n) => savePrefs(setDefaultPayment(saveName(prefs, 'payments', n), n, account))}
        onRename={(from, to) => savePrefs(renameName(prefs, 'payments', from, to))}
        onRemove={(n) => savePrefs(removeName(prefs, 'payments', n))}
      />
      <Label>Account</Label>
      <AccountChips
        value={account}
        accounts={accounts}
        onChange={(a) => savePrefs(setDefaultPayment(prefs, payment, a))}
        onAdd={(n) => savePrefs(setDefaultPayment(saveName(prefs, 'accounts', n), payment, n))}
        onRename={(from, to) => savePrefs(renameName(prefs, 'accounts', from, to))}
        onRemove={(n) => savePrefs(removeName(prefs, 'accounts', n))}
      />
      <p className="mt-4 px-1 text-[13px] text-ink-3">
        Picked for you on new spending, income and bills, and on food you log. Tap the selected payment again to have no default
      </p>
      <div className="h-2" />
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
    </Sheet>
  );
}

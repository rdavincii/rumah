import { useMemo } from 'react';
import { useApp } from '@/app/state';
import { paymentMethodOptions } from '@/lib/money';
import { ComboSelect } from './ui';

/** Payment methods already used (expenses, purchases, bills, income) plus the presets. */
export function usePaymentMethods(): string[] {
  const { tables } = useApp();
  return useMemo(
    () =>
      paymentMethodOptions([
        ...tables.expenses.map((e) => e.paymentMethod),
        ...tables.purchases.map((p) => p.paymentMethod),
        ...(tables.bills ?? []).map((b) => b.paymentMethod),
        ...(tables.incomes ?? []).map((i) => i.paymentMethod),
      ]),
    [tables.expenses, tables.purchases, tables.bills, tables.incomes],
  );
}

/** Dropdown of payment methods (Cash, cards, e-wallets…) with "+ Add method…". */
export function PaymentMethodInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const options = usePaymentMethods();
  return (
    <ComboSelect
      value={value}
      onChange={onChange}
      options={options}
      emptyLabel="Not set"
      addLabel="+ Add method…"
      placeholder="e.g. Maybank card"
      aria-label="Paid with"
    />
  );
}

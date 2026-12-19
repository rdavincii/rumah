import { useMemo, useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { buyItem } from '@/lib/actions';
import { isoDate } from '@/lib/dates';
import { rm, stockLabel } from '@/lib/format';
import { Button, ComboSelect, DateInput, Field, NumberInput, Sheet } from './ui';
import { commitWithUndo } from './toast';

/** Common Malaysian shops, offered after the ones the household already uses. */
export const STORE_PRESETS = ['Lotus’s', 'AEON', 'Mydin', '99 Speedmart', 'Jaya Grocer', 'Giant', 'Econsave', 'Watsons', 'Guardian', 'Shopee', 'Lazada', 'GrabFood', 'Foodpanda'];

/** Shops from purchases, receipts, expenses, bills, shopping list and items (most used first), then presets. */
export function useKnownStores(): string[] {
  const { tables } = useApp();
  return useMemo(() => {
    const counts = new Map<string, { name: string; n: number }>();
    const add = (s: string | undefined, w = 1) => {
      const t = s?.trim();
      if (!t || t === 'Anywhere') return;
      const k = t.toLowerCase();
      const cur = counts.get(k);
      if (cur) cur.n += w;
      else counts.set(k, { name: t, n: w });
    };
    for (const p of tables.purchases) add(p.store);
    for (const r of tables.receipts) add(r.store);
    for (const e of tables.expenses) add(e.merchant);
    for (const b of tables.bills ?? []) add(b.merchant);
    for (const s of tables.shopping) add(s.store, 0);
    for (const i of tables.items) add(i.defaultStore, 0);
    const used = [...counts.values()].sort((a, b) => b.n - a.n).map((x) => x.name);
    const seen = new Set(used.map((s) => s.toLowerCase()));
    return [...used, ...STORE_PRESETS.filter((s) => !seen.has(s.toLowerCase()))];
  }, [tables.purchases, tables.receipts, tables.expenses, tables.bills, tables.shopping, tables.items]);
}

export function StoreInput({
  value,
  onChange,
  emptyLabel = 'Not set',
  'aria-label': ariaLabel = 'Store',
}: {
  value: string;
  onChange: (v: string) => void;
  emptyLabel?: string;
  'aria-label'?: string;
}) {
  const stores = useKnownStores();
  return (
    <ComboSelect
      value={value}
      onChange={onChange}
      options={stores}
      emptyLabel={emptyLabel}
      addLabel="+ Add shop…"
      placeholder="e.g. Lotus’s, Watsons…"
      aria-label={ariaLabel}
    />
  );
}

export function BuySheet({ itemId, onClose }: { itemId: string; onClose: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const item = tables.items.find((i) => i.id === itemId);
  const lastPurchase = useMemo(
    () => tables.purchases.filter((p) => p.itemId === itemId).sort((a, b) => b.date.localeCompare(a.date))[0],
    [tables.purchases, itemId],
  );

  const [qty, setQty] = useState<number | undefined>(lastPurchase?.qty ?? 1);
  const [price, setPrice] = useState<number | undefined>(item?.defaultPrice ?? lastPurchase?.unitPrice);
  const [store, setStore] = useState(item?.defaultStore ?? lastPurchase?.store ?? '');
  const [date, setDate] = useState(isoDate());
  const [expiry, setExpiry] = useState('');

  if (!item) return null;
  const total = (qty ?? 0) * (price ?? 0);

  const save = () => {
    if (!qty || qty <= 0) return;
    const ops = buyItem(
      item,
      { qty, unitPrice: price ?? 0, store: store.trim(), date, expiryDate: expiry || undefined },
      { memberId: me?.id },
      tables.shopping,
    );
    commitWithUndo(ops, `Bought ${qty} ${item.unit} of ${item.name}`);
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title={`Bought: ${item.name}`}
      footer={
        <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!qty || qty <= 0}>
          <ShoppingCart size={18} /> Add to stock{total > 0 ? <span className="tabular-nums">{` · ${rm(total)}`}</span> : ''}
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Quantity (${item.unit})`}>
          <NumberInput value={qty} onChange={setQty} min={0} aria-label={`Quantity (${item.unit})`} />
        </Field>
        <Field label="Price per unit (RM)">
          <NumberInput value={price} onChange={setPrice} min={0} step={0.01} placeholder="0.00" money aria-label="Price per unit (RM)" />
        </Field>
      </div>
      <Field label="Store">
        <StoreInput value={store} onChange={setStore} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date bought">
          <DateInput value={date} onChange={setDate} clearable={false} max={isoDate()} aria-label="Date bought" />
        </Field>
        <Field label="Expiry date (optional)">
          <DateInput value={expiry} onChange={setExpiry} aria-label="Expiry date" />
        </Field>
      </div>
      <p className="text-xs text-ink-3 tabular-nums">
        Stock goes from {stockLabel(item)} to {stockLabel({ ...item, qty: item.qty + (qty ?? 0) })}. It will also be
        removed from the shopping list.
      </p>
    </Sheet>
  );
}

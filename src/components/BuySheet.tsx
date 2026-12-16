import { useMemo, useState } from 'react';
import { ShoppingCart } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { buyItem } from '@/lib/actions';
import { isoDate } from '@/lib/dates';
import { rm } from '@/lib/format';
import { Button, Field, Input, NumberInput, Sheet } from './ui';
import { commitWithUndo } from './toast';

export function useKnownStores(): string[] {
  const { tables } = useApp();
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of tables.purchases) if (p.store) counts.set(p.store, (counts.get(p.store) ?? 0) + 1);
    for (const i of tables.items) if (i.defaultStore && !counts.has(i.defaultStore)) counts.set(i.defaultStore, 0);
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
  }, [tables.purchases, tables.items]);
}

export function StoreInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const stores = useKnownStores();
  return (
    <>
      <Input list="rumah-stores" value={value} onChange={(e) => onChange(e.target.value)} placeholder="e.g. Lotus's, Watsons" />
      <datalist id="rumah-stores">
        {stores.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
    </>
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
          <ShoppingCart size={18} /> Add to stock{total > 0 ? ` · ${rm(total)}` : ''}
        </Button>
      }
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label={`Quantity (${item.unit})`}>
          <NumberInput value={qty} onChange={setQty} min={0} />
        </Field>
        <Field label="Price per unit (RM)">
          <NumberInput value={price} onChange={setPrice} min={0} step={0.01} placeholder="0.00" />
        </Field>
      </div>
      <Field label="Store">
        <StoreInput value={store} onChange={setStore} />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date bought">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Expiry date (optional)">
          <Input type="date" value={expiry} onChange={(e) => setExpiry(e.target.value)} />
        </Field>
      </div>
      <p className="text-xs text-ink-3">
        Stock goes from {item.qty} to {Math.round((item.qty + (qty ?? 0)) * 100) / 100} {item.unit}. It will also be
        removed from the shopping list.
      </p>
    </Sheet>
  );
}

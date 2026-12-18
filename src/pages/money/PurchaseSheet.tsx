import { useState } from 'react';
import { Trash2 } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { StoreInput } from '@/components/BuySheet';
import { PaymentMethodInput } from '@/components/PaymentInput';
import { commitWithUndo } from '@/components/toast';
import { Button, DateInput, Field, Input, NumberInput, Select, Sheet } from '@/components/ui';
import { CATEGORIES } from '@/lib/categories';
import { formatRM, rmToSen } from '@/lib/food/money';
import { dayKey, zonedToEpoch } from '@/lib/food/time';
import type { Category, Op, Purchase } from '@/lib/types';
import { receiptSyncOps } from './model';
import { accountOptions, removeName, renameName, saveName } from '@/lib/moneyForm';
import { AccountChips } from './EntryChips';
import { useMoneyPrefs, useUsedAccounts } from './prefs';
import { TZ, useBudgetCheck, withAlert } from './shared';

const round2 = (n: number) => Math.round(n * 100) / 100;

/** Edit a grocery purchase row. Money only: stock levels are not touched. */
export function PurchaseSheet({ purchase, onClose }: { purchase: Purchase; onClose: () => void }) {
  const { tables } = useApp();
  const checkBudget = useBudgetCheck();
  const [name, setName] = useState(purchase.name);
  const [store, setStore] = useState(purchase.store ?? '');
  const [date, setDate] = useState((purchase.date || dayKey(Date.now(), TZ)).slice(0, 10));
  const [qty, setQty] = useState<number | undefined>(Number(purchase.qty) || 1);
  const [unitPrice, setUnitPrice] = useState<number | undefined>(Number(purchase.unitPrice) || undefined);
  const [total, setTotal] = useState<number | undefined>(Number(purchase.total) || undefined);
  const [totalTouched, setTotalTouched] = useState(false);
  const [category, setCategory] = useState<Category>(purchase.category || 'other');
  const [paymentMethod, setPaymentMethod] = useState(purchase.paymentMethod ?? '');
  const [account, setAccount] = useState(purchase.account ?? '');
  const [prefs, savePrefs] = useMoneyPrefs(useMe()?.id ?? '');
  const accounts = accountOptions(prefs, useUsedAccounts(), account);
  const [err, setErr] = useState<string | null>(null);

  const receipt = purchase.receiptId ? tables.receipts.find((r) => r.id === purchase.receiptId) : undefined;

  function changeQty(n: number | undefined) {
    setQty(n);
    if (!totalTouched && n != null && unitPrice != null) setTotal(round2(n * unitPrice));
  }
  function changeUnit(n: number | undefined) {
    setUnitPrice(n);
    if (!totalTouched && n != null && qty != null) setTotal(round2(qty * n));
  }

  function save() {
    if (!name.trim()) return setErr('Enter a name');
    if (!qty || qty <= 0) return setErr('Enter a quantity');
    const t = total ?? (unitPrice != null ? round2(qty * unitPrice) : undefined);
    if (t == null || t < 0) return setErr('Enter a total, e.g. 12.50');
    const row = {
      id: purchase.id,
      name: name.trim(),
      store: store.trim(),
      date,
      qty,
      unitPrice: round2(unitPrice ?? t / qty),
      total: round2(t),
      category,
      paymentMethod: paymentMethod.trim(),
      account: account.trim(),
    };
    const ops: Op[] = [
      { t: 'upsert', table: 'purchases', row },
      ...receiptSyncOps(tables.purchases, tables.receipts, purchase.receiptId, { upsert: { id: purchase.id, total: row.total } }),
    ];
    const ts = zonedToEpoch(date, 12, 0, TZ);
    const alert = checkBudget({ removeId: purchase.id, add: { id: purchase.id, ts, amountSen: rmToSen(row.total), category: 'Groceries', scope: 'household', memberId: purchase.memberId } });
    commitWithUndo(ops, withAlert('Purchase updated', alert));
    onClose();
  }

  function remove() {
    const ops: Op[] = [
      { t: 'delete', table: 'purchases', id: purchase.id },
      ...receiptSyncOps(tables.purchases, tables.receipts, purchase.receiptId, { deleteId: purchase.id }),
    ];
    commitWithUndo(ops, `Deleted ${purchase.name} (${formatRM(rmToSen(Number(purchase.total) || 0))})`);
    onClose();
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title="Edit purchase"
      footer={
        <div className="flex gap-2">
          <Button variant="danger" aria-label="Delete purchase" onClick={remove}>
            <Trash2 size={16} />
          </Button>
          <Button variant="primary" className="flex-1" onClick={save}>Save</Button>
        </div>
      }
    >
      <Field label="Name">
        <Input name="name" autoComplete="off" value={name} onChange={(e) => setName(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Shop">
          <StoreInput value={store} onChange={setStore} aria-label="Shop" />
        </Field>
        <Field label="Date">
          <DateInput value={date} onChange={setDate} clearable={false} max={dayKey(Date.now(), TZ)} aria-label="Date" />
        </Field>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Qty">
          <NumberInput value={qty} onChange={changeQty} min={0} aria-label="Quantity" className="tabular-nums" />
        </Field>
        <Field label="Unit (RM)">
          <NumberInput value={unitPrice} onChange={changeUnit} min={0} aria-label="Unit price" className="tabular-nums" />
        </Field>
        <Field label="Total (RM)">
          <NumberInput
            value={total}
            onChange={(n) => {
              setTotal(n);
              setTotalTouched(true);
            }}
            min={0}
            aria-label="Total"
            className="tabular-nums"
          />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Category">
          <Select value={category} onChange={(e) => setCategory(e.target.value as Category)}>
            {CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Paid with">
          <PaymentMethodInput value={paymentMethod} onChange={setPaymentMethod} />
        </Field>
      </div>
      <div className="mb-3">
        <span className="mb-1 block text-[13px] font-medium text-ink-2">Account</span>
        <AccountChips
          value={account}
          accounts={accounts}
          onChange={setAccount}
          onAdd={(n) => savePrefs(saveName(prefs, 'accounts', n))}
          onRename={(from, to) => savePrefs(renameName(prefs, 'accounts', from, to))}
          onRemove={(n) => savePrefs(removeName(prefs, 'accounts', n))}
        />
      </div>
      <p className="mb-2 text-xs text-ink-3">
        Changes the money record only, not stock levels.
        {receipt ? ` The ${receipt.store || 'receipt'} receipt total updates to match.` : ''}
      </p>
      {err && <p role="alert" className="text-sm text-danger">{err}</p>}
    </Sheet>
  );
}

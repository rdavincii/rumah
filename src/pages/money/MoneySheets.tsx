// The Money tab's add / edit sheets live here, not in SpendingPage, so that opening one
// (including the round + button's ?add= link) only re-renders this small host and never the
// page with its charts. The page drives it through a ref.
import { useCallback, useEffect, useImperativeHandle, useState, type Ref } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, ReceiptText, TrendingUp, Wallet } from 'lucide-react';
import { useSheets } from '@/app/sheets';
import { Sheet } from '@/components/ui';
import type { Expense } from '@/lib/food/types';
import type { Bill, Income } from '@/lib/money';
import type { Purchase } from '@/lib/types';
import { BudgetsSheet } from './BudgetsSheet';
import { MoneyEntrySheet } from './MoneyEntrySheet';
import type { View } from './model';
import { PurchaseSheet } from './PurchaseSheet';
import { takePendingReceipt } from './receiptHandoff';

export interface MoneySheetsApi {
  editSpend(row: Partial<Expense>): void;
  editPurchase(p: Purchase): void;
  editIncome(i: Partial<Income>): void;
  editBill(b: Partial<Bill>): void;
  newSpend(): void;
  newIncome(): void;
  newBill(): void;
  budgets(): void;
}

export function MoneySheets({ view, memberId, ref }: { view: View; memberId: string; ref?: Ref<MoneySheetsApi> }) {
  const { openReceipt } = useSheets();
  const [editing, setEditing] = useState<Partial<Expense> | null>(null);
  const [editPurchase, setEditPurchase] = useState<Purchase | null>(null);
  const [editIncome, setEditIncome] = useState<Partial<Income> | null>(null);
  const [editBill, setEditBill] = useState<Partial<Bill> | null>(null);
  const [budgetsOpen, setBudgetsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);

  const newSpend = useCallback(() => setEditing({ scope: view === 'household' ? 'household' : undefined }), [view]);
  const newIncome = useCallback(() => setEditIncome({ scope: view === 'household' ? 'household' : undefined }), [view]);
  const newBill = useCallback(() => setEditBill({ scope: view === 'mine' ? 'personal' : 'household' }), [view]);

  useImperativeHandle(
    ref,
    () => ({
      editSpend: setEditing,
      editPurchase: setEditPurchase,
      editIncome: setEditIncome,
      editBill: setEditBill,
      newSpend,
      newIncome,
      newBill,
      budgets: () => setBudgetsOpen(true),
    }),
    [newSpend, newIncome, newBill],
  );

  // The round + button (Layout) opens these via ?add=1 | spend | income | bill | menu | receipt.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const add = params.get('add');
    if (!add) return;
    if (add === 'income') newIncome();
    else if (add === 'bill') newBill();
    else if (add === 'menu') setAddOpen(true);
    else if (add === 'receipt') {
      // A photo taken or chosen by pressing and holding the + button: the shared receipt screen reads it.
      const f = takePendingReceipt();
      openReceipt({ file: f ?? undefined, from: 'money', scope: view === 'household' ? 'household' : undefined });
    } else newSpend();
    setParams({}, { replace: true });
  }, [params, setParams, newSpend, newIncome, newBill, openReceipt, view]);

  return (
    <>
      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Add">
        <div className="grid grid-cols-2 gap-2 pb-2">
          {[
            { label: 'Add spending', icon: Wallet, run: newSpend },
            { label: 'Add income', icon: TrendingUp, run: newIncome },
            { label: 'Add bill', icon: CalendarClock, run: newBill },
            { label: 'Scan receipt', icon: ReceiptText, run: () => openReceipt({ from: 'money', scope: view === 'household' ? 'household' : undefined }) },
          ].map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                setAddOpen(false);
                a.run();
              }}
              className="flex flex-col items-center gap-2 rounded-2xl bg-muted px-3 py-4 text-sm font-medium active:opacity-60"
            >
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent-soft text-accent">
                <a.icon size={22} />
              </span>
              {a.label}
            </button>
          ))}
        </div>
      </Sheet>

      {editing && (
        <MoneyEntrySheet expense={editing} memberId={memberId} onClose={() => setEditing(null)} />
      )}
      {editPurchase && <PurchaseSheet purchase={editPurchase} onClose={() => setEditPurchase(null)} />}
      {editIncome && <MoneyEntrySheet income={editIncome} memberId={memberId} onClose={() => setEditIncome(null)} />}
      {editBill && <MoneyEntrySheet bill={editBill} memberId={memberId} onClose={() => setEditBill(null)} />}
      {budgetsOpen && <BudgetsSheet memberId={memberId} onClose={() => setBudgetsOpen(false)} />}
    </>
  );
}

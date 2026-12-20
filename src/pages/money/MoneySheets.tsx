// The Money tab's add / edit sheets live here, not in SpendingPage, so that opening one
// (including the round + button's ?add= link) only re-renders this small host and never the
// page with its charts. The page drives it through a ref.
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CalendarClock, ReceiptText, TrendingUp, Wallet } from 'lucide-react';
import { useApp } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { toast } from '@/components/toast';
import { Sheet } from '@/components/ui';
import type { Expense } from '@/lib/food/types';
import type { Bill, Income } from '@/lib/money';
import { attachPhotoTo } from '@/lib/photos';
import type { Purchase } from '@/lib/types';
import { PhotoSourceSheet } from '@/pages/food/PhotoSourceSheet';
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
  const { tables } = useApp();
  const [editing, setEditing] = useState<Partial<Expense> | null>(null);
  const [scanFile, setScanFile] = useState<File | undefined>();
  const [editPurchase, setEditPurchase] = useState<Purchase | null>(null);
  const [editIncome, setEditIncome] = useState<Partial<Income> | null>(null);
  const [editBill, setEditBill] = useState<Partial<Bill> | null>(null);
  const [budgetsOpen, setBudgetsOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  // After meals are logged from a receipt: offer a photo for them (kept after the sheet closes).
  const [photoAsk, setPhotoAsk] = useState(false);
  const photoFor = useRef<{ ids: string[]; name: string } | null>(null);
  const keepPhotos = tables.foodProfiles.find((p) => p.id === memberId)?.keepMealPhotos !== false;

  const newSpend = useCallback(() => setEditing({ scope: view === 'household' ? 'household' : 'personal' }), [view]);
  const newIncome = useCallback(() => setEditIncome({ scope: view === 'household' ? 'household' : 'personal' }), [view]);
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
    else {
      // receipt: a photo taken or chosen by pressing and holding the + button.
      const f = add === 'receipt' ? takePendingReceipt() : null;
      if (f) setScanFile(f);
      newSpend();
    }
    setParams({}, { replace: true });
  }, [params, setParams, newSpend, newIncome, newBill]);

  const mealsSaved = useCallback(
    (ids: string[], name: string) => {
      if (!ids.length || !keepPhotos) return;
      photoFor.current = { ids, name };
      setPhotoAsk(true);
    },
    [keepPhotos],
  );

  function attachMealPhoto(file: File) {
    const target = photoFor.current;
    photoFor.current = null;
    if (!target) return;
    void Promise.all(
      target.ids.map((id) => attachPhotoTo({ table: 'meals', field: 'photoUrl', id, name: target.name || 'Meal', file, maxSide: 800, quality: 0.7 })),
    )
      .then(() => toast(target.ids.length > 1 ? 'Photo added to the meals' : 'Photo added to the meal'))
      .catch((e: Error) => toast(`Photo not saved: ${e.message}`));
  }

  return (
    <>
      <Sheet open={addOpen} onClose={() => setAddOpen(false)} title="Add">
        <div className="grid grid-cols-2 gap-2 pb-2">
          {[
            { label: 'Add spending', icon: Wallet, run: newSpend },
            { label: 'Add income', icon: TrendingUp, run: newIncome },
            { label: 'Add bill', icon: CalendarClock, run: newBill },
            { label: 'Scan receipt', icon: ReceiptText, run: () => openReceipt() },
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
        <MoneyEntrySheet
          expense={editing}
          memberId={memberId}
          scanFile={scanFile}
          onMealsSaved={mealsSaved}
          onClose={() => {
            setEditing(null);
            setScanFile(undefined);
          }}
        />
      )}
      {editPurchase && <PurchaseSheet purchase={editPurchase} onClose={() => setEditPurchase(null)} />}
      {editIncome && <MoneyEntrySheet income={editIncome} memberId={memberId} onClose={() => setEditIncome(null)} />}
      {editBill && <MoneyEntrySheet bill={editBill} memberId={memberId} onClose={() => setEditBill(null)} />}
      {budgetsOpen && <BudgetsSheet memberId={memberId} onClose={() => setBudgetsOpen(false)} />}
      {/* Cancel skips the photo; the meals are already saved. */}
      <PhotoSourceSheet open={photoAsk} title="Add a photo of your meal?" onPick={attachMealPhoto} onClose={() => setPhotoAsk(false)} />
    </>
  );
}

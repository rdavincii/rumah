import { Suspense, createContext, lazy, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Item } from '@/lib/types';
import type { DetailField } from '@/lib/completeness';
import { BuySheet } from '@/components/BuySheet';
import type { ReceiptOpenOpts } from '@/components/receipt/ReceiptReview';
import type { StatementOpen } from '@/lib/statementFiles';
import { chunks } from './chunks';

// The big sheets (and the camera, scanner and animation code they bring) load when first opened.
const ItemFormSheet = lazy(() => chunks.itemForm().then((m) => ({ default: m.ItemFormSheet })));
const ScanSheet = lazy(() => chunks.scan().then((m) => ({ default: m.ScanSheet })));
const ReceiptReview = lazy(() => chunks.receipt().then((m) => ({ default: m.ReceiptReview })));
const StatementReview = lazy(() => chunks.statement().then((m) => ({ default: m.StatementReview })));

export type ItemDraft = Partial<Item> & {
  /** A photo to attach when the item is saved (e.g. the one used to identify it). */
  photo?: Blob;
};

export type { ReceiptOpenOpts };

export interface SheetsApi {
  openBuy: (itemId: string) => void;
  /** \focus: open scrolled to that detail (\"Complete details\"). */
  openItemForm: (opts?: { itemId?: string; draft?: ItemDraft; focus?: DetailField }) => void;
  openScan: () => void;
  /**
   * The one receipt screen (Money, Home and Food all open it): photo -> read -> review Groceries /
   * Meals / Other -> one Save. `file` reads that photo straight away, `parsed` skips reading,
   * `linkMealId` links a meal that's already logged to its receipt line.
   */
  openReceipt: (opts?: ReceiptOpenOpts) => void;
  /** Reads a bank statement (`files`), or goes on with one that was read before (`id`). */
  openStatement: (opts?: StatementOpen) => void;
}

const Ctx = createContext<SheetsApi | null>(null);

/** For code outside React (background jobs finishing) that needs to open a sheet. */
export const sheetsRef: { current: SheetsApi | null } = { current: null };

export function useSheets(): SheetsApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSheets outside SheetsProvider');
  return v;
}

/** Hosts the app-wide sheets (buy, add/edit item, scan, receipt) so any screen can open them. */
export function SheetsProvider({ children }: { children: ReactNode }) {
  const [buyId, setBuyId] = useState<string | null>(null);
  const [form, setForm] = useState<{ itemId?: string; draft?: ItemDraft; focus?: DetailField; key: number } | null>(null);
  const [scan, setScan] = useState(false);
  const [receipt, setReceipt] = useState<{ opts: ReceiptOpenOpts; key: number } | null>(null);
  const [statement, setStatement] = useState<{ opts: StatementOpen; key: number } | null>(null);

  const openItemForm = useCallback(
    (opts?: { itemId?: string; draft?: ItemDraft; focus?: DetailField }) => setForm({ ...(opts ?? {}), key: Date.now() }),
    [],
  );
  const api = useMemo<SheetsApi>(
    () => ({
      openBuy: setBuyId,
      openItemForm,
      openScan: () => setScan(true),
      openReceipt: (opts) => setReceipt({ opts: opts ?? {}, key: Date.now() }),
      openStatement: (opts) => setStatement({ opts: opts ?? {}, key: Date.now() }),
    }),
    [openItemForm],
  );
  sheetsRef.current = api;

  return (
    <Ctx.Provider value={api}>
      {children}
      {buyId && <BuySheet itemId={buyId} onClose={() => setBuyId(null)} />}
      <Suspense fallback={null}>
      {form && <ItemFormSheet key={form.key} itemId={form.itemId} draft={form.draft} focus={form.focus} onClose={() => setForm(null)} />}
      {scan && <ScanSheet onClose={() => setScan(false)} />}
      {receipt && <ReceiptReview key={receipt.key} {...receipt.opts} onClose={() => setReceipt(null)} />}
      {statement && <StatementReview key={statement.key} {...statement.opts} onClose={() => setStatement(null)} />}
      </Suspense>
    </Ctx.Provider>
  );
}

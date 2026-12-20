import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Item } from '@/lib/types';
import type { ParsedReceipt } from '@/lib/receipt';
import type { DetailField } from '@/lib/completeness';
import { BuySheet } from '@/components/BuySheet';
import { ItemFormSheet } from '@/components/ItemFormSheet';
import { ScanSheet } from '@/components/ScanSheet';
import { ReceiptSheet } from '@/components/ReceiptSheet';

export type ItemDraft = Partial<Item> & {
  /** A photo to attach when the item is saved (e.g. the one used to identify it). */
  photo?: Blob;
};

export interface SheetsApi {
  openBuy: (itemId: string) => void;
  /** ocus: open scrolled to that detail (\"Complete details\"). */
  openItemForm: (opts?: { itemId?: string; draft?: ItemDraft; focus?: DetailField }) => void;
  openScan: () => void;
  openReceipt: (opts?: { parsed?: ParsedReceipt }) => void;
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
  const [receipt, setReceipt] = useState<{ parsed?: ParsedReceipt; key: number } | null>(null);

  const openItemForm = useCallback(
    (opts?: { itemId?: string; draft?: ItemDraft; focus?: DetailField }) => setForm({ ...(opts ?? {}), key: Date.now() }),
    [],
  );
  const api = useMemo<SheetsApi>(
    () => ({
      openBuy: setBuyId,
      openItemForm,
      openScan: () => setScan(true),
      openReceipt: (opts) => setReceipt({ parsed: opts?.parsed, key: Date.now() }),
    }),
    [openItemForm],
  );
  sheetsRef.current = api;

  return (
    <Ctx.Provider value={api}>
      {children}
      {buyId && <BuySheet itemId={buyId} onClose={() => setBuyId(null)} />}
      {form && <ItemFormSheet key={form.key} itemId={form.itemId} draft={form.draft} focus={form.focus} onClose={() => setForm(null)} />}
      {scan && (
        <ScanSheet
          onClose={() => setScan(false)}
          onReceipt={() => {
            setScan(false);
            setReceipt({ key: Date.now() });
          }}
        />
      )}
      {receipt && <ReceiptSheet key={receipt.key} parsed={receipt.parsed} onClose={() => setReceipt(null)} />}
    </Ctx.Provider>
  );
}

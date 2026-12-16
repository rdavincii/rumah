import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import type { Item } from '@/lib/types';
import { BuySheet } from '@/components/BuySheet';
import { ItemFormSheet } from '@/components/ItemFormSheet';
import { ScanSheet } from '@/components/ScanSheet';
import { ReceiptSheet } from '@/components/ReceiptSheet';

type ItemDraft = Partial<Item>;

interface SheetsApi {
  openBuy: (itemId: string) => void;
  openItemForm: (opts?: { itemId?: string; draft?: ItemDraft }) => void;
  openScan: () => void;
  openReceipt: () => void;
}

const Ctx = createContext<SheetsApi | null>(null);

export function useSheets(): SheetsApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useSheets outside SheetsProvider');
  return v;
}

/** Hosts the app-wide sheets (buy, add/edit item, scan, receipt) so any screen can open them. */
export function SheetsProvider({ children }: { children: ReactNode }) {
  const [buyId, setBuyId] = useState<string | null>(null);
  const [form, setForm] = useState<{ itemId?: string; draft?: ItemDraft } | null>(null);
  const [scan, setScan] = useState(false);
  const [receipt, setReceipt] = useState(false);

  const openItemForm = useCallback((opts?: { itemId?: string; draft?: ItemDraft }) => setForm(opts ?? {}), []);
  const api = useMemo<SheetsApi>(
    () => ({
      openBuy: setBuyId,
      openItemForm,
      openScan: () => setScan(true),
      openReceipt: () => setReceipt(true),
    }),
    [openItemForm],
  );

  return (
    <Ctx.Provider value={api}>
      {children}
      {buyId && <BuySheet itemId={buyId} onClose={() => setBuyId(null)} />}
      {form && <ItemFormSheet itemId={form.itemId} draft={form.draft} onClose={() => setForm(null)} />}
      {scan && (
        <ScanSheet
          onClose={() => setScan(false)}
          onReceipt={() => {
            setScan(false);
            setReceipt(true);
          }}
        />
      )}
      {receipt && <ReceiptSheet onClose={() => setReceipt(false)} />}
    </Ctx.Provider>
  );
}

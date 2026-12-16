import { useState } from 'react';
import { Loader2, Plus, Receipt, ScanBarcode } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { lookupBarcode } from '@/lib/off';
import { fmtQty } from '@/lib/format';
import type { Item } from '@/lib/types';
import { BarcodeScanner } from './BarcodeScanner';
import { ItemThumb, useQuickActions } from './ItemCard';
import { Button, Input, Segmented, Sheet } from './ui';

type Mode = 'barcode' | 'receipt';

export function ScanSheet({ onClose, onReceipt }: { onClose: () => void; onReceipt: () => void }) {
  const { tables } = useApp();
  const { openItemForm } = useSheets();
  const navigate = useNavigate();
  const q = useQuickActions();
  const [mode, setMode] = useState<Mode>('barcode');
  const [manual, setManual] = useState('');
  const [found, setFound] = useState<Item | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const handle = async (raw: string) => {
    const code = raw.trim();
    if (!code || busy) return;
    setMessage(null);
    const existing = tables.items.find((i) => i.barcode === code && !i.archived);
    if (existing) {
      setFound(existing);
      return;
    }
    setFound(null);
    setBusy(code);
    try {
      const info = await lookupBarcode(code);
      onClose();
      openItemForm({
        draft: info
          ? { name: info.name, brand: info.brand, imageUrl: info.imageUrl, category: info.category, barcode: code }
          : { barcode: code },
      });
    } catch {
      setMessage('Lookup failed. You can still add the item manually.');
    } finally {
      setBusy(null);
    }
  };

  const live = found ? tables.items.find((i) => i.id === found.id) ?? found : null;

  return (
    <Sheet open onClose={onClose} title="Scan">
      <div className="mb-4">
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'barcode', label: 'Barcode' },
            { value: 'receipt', label: 'Receipt' },
          ]}
        />
      </div>

      {mode === 'barcode' ? (
        <>
          <BarcodeScanner onDetected={handle} paused={!!busy || !!live} />
          {busy && (
            <p className="mt-3 flex items-center gap-2 text-sm text-ink-2">
              <Loader2 size={16} className="animate-spin" /> Looking up {busy}…
            </p>
          )}
          {message && <p className="mt-3 text-sm text-danger">{message}</p>}

          {live && (
            <div className="mt-3 rounded-2xl border border-line p-3">
              <div className="mb-3 flex items-center gap-3">
                <ItemThumb item={live} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{live.name}</p>
                  <p className="text-xs text-ink-3">
                    {fmtQty(live.qty)} {live.unit} in stock
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    onClose();
                    navigate(`/item/${live.id}`);
                  }}
                >
                  Open
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button onClick={() => q.used(live)} disabled={live.qty <= 0}>
                  Used 1
                </Button>
                <Button
                  variant="primary"
                  onClick={() => {
                    onClose();
                    q.bought(live);
                  }}
                >
                  Bought
                </Button>
              </div>
              <button type="button" className="mt-3 w-full text-center text-xs text-ink-3" onClick={() => setFound(null)}>
                Scan another
              </button>
            </div>
          )}

          <form
            className="mt-4 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              void handle(manual);
            }}
          >
            <Input value={manual} onChange={(e) => setManual(e.target.value)} placeholder="Or type a barcode" inputMode="numeric" />
            <Button type="submit" variant="soft" className="h-11 shrink-0">
              <ScanBarcode size={18} />
            </Button>
          </form>
          <Button
            variant="ghost"
            className="mt-2 w-full"
            onClick={() => {
              onClose();
              openItemForm();
            }}
          >
            <Plus size={16} /> Add item without barcode
          </Button>
        </>
      ) : (
        <div className="py-4 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <Receipt size={26} />
          </div>
          <p className="font-medium">Scan a shopping receipt</p>
          <p className="mx-auto mt-1 max-w-xs text-sm text-ink-3">
            Take a photo and Gemini reads the items and prices. You check the matches before anything is saved.
          </p>
          <Button variant="primary" size="lg" className="mt-5 w-full" onClick={onReceipt}>
            Continue
          </Button>
        </div>
      )}
    </Sheet>
  );
}

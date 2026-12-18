import { useRef, useState } from 'react';
import { Camera, Loader2, PenLine, Plus, Receipt, ScanBarcode } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApp } from '@/app/state';
import { sheetsRef, useSheets } from '@/app/sheets';
import { AI_SETUP_HINT, api, friendlyAiError, isRetryableAiError } from '@/lib/api';
import { CATEGORIES } from '@/lib/categories';
import { startJob } from '@/lib/jobs';
import { lookupBarcode } from '@/lib/off';
import { prepareImage } from '@/lib/photos';
import { guessCategory } from '@/lib/receipt';
import { portionsOf, stockLabel, usedLabel } from '@/lib/format';
import { tapAmount } from '@/lib/actions';
import type { Category, Item } from '@/lib/types';
import { BarcodeScanner } from './BarcodeScanner';
import { ItemThumb, useQuickActions } from './ItemCard';
import { toast } from './toast';
import { Button, Input, Segmented, Sheet } from './ui';

type Mode = 'barcode' | 'receipt';

export function ScanSheet({ onClose, onReceipt }: { onClose: () => void; onReceipt: () => void }) {
  const { tables, config } = useApp();
  const { openItemForm } = useSheets();
  const navigate = useNavigate();
  const q = useQuickActions();
  const [mode, setMode] = useState<Mode>('barcode');
  const [manual, setManual] = useState('');
  const [found, setFound] = useState<Item | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Barcode that no product database knows. */
  const [unknown, setUnknown] = useState<string | null>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const canIdentify = config.mode === 'sheets' && !!config.url && config.hasGemini !== false;

  const handle = async (raw: string) => {
    const code = raw.trim();
    if (!code || busy) return;
    setMessage(null);
    setUnknown(null);
    const existing = tables.items.find((i) => i.barcode === code && !i.archived);
    if (existing) {
      setFound(existing);
      return;
    }
    setFound(null);
    setBusy(`Looking up ${code}…`);
    try {
      const info = await lookupBarcode(code);
      if (!info) {
        setUnknown(code);
        return;
      }
      onClose();
      openItemForm({
        draft: { name: info.name, brand: info.brand, imageUrl: info.imageUrl, category: info.category, barcode: code },
      });
    } catch {
      setMessage('Lookup failed. You can still add the item manually.');
    } finally {
      setBusy(null);
    }
  };

  const identify = async (file: File | undefined) => {
    if (!file || !unknown) return;
    const barcode = unknown;
    setMessage(null);
    try {
      const img = await prepareImage(file, 1024, 0.75);
      const cfg = { url: config.url, passcode: config.passcode };
      const run = () =>
        startJob<{ name: string; brand?: string; category: Category } | { failed: string }>({
          label: 'Reading product photo',
          work: async () => {
            try {
              const { product: p } = await api.identifyProduct(cfg, img.data, img.mime);
              const name = [p.name, p.size && !p.name.includes(p.size) ? p.size : ''].filter(Boolean).join(' ').trim();
              const category = (CATEGORIES.some((c) => c.id === p.category) ? p.category : guessCategory(name)) as Category;
              return { name, brand: p.brand || undefined, category };
            } catch (e) {
              const msg = (e as Error)?.message;
              // Busy / timed out: finish as a "try again" entry that re-sends the same photo.
              if (isRetryableAiError(msg)) return { failed: msg };
              throw new Error(friendlyAiError(msg));
            }
          },
          doneLabel: (d) => ('failed' in d ? 'The AI is busy. Tap to try again with the same photo' : `Found: ${d.name || 'product'}`),
          review: (d) => {
            if ('failed' in d) {
              run();
              toast('Trying the same photo again…');
            } else sheetsRef.current?.openItemForm({ draft: { ...d, barcode, photo: file } });
          },
        });
      run();
      toast('Reading the packaging in the background. Keep using Rumah.');
      onClose();
    } catch (e) {
      setMessage((e as Error).message || 'Could not read the photo.');
    }
  };

  const live = found ? tables.items.find((i) => i.id === found.id) ?? found : null;

  return (
    <Sheet open onClose={onClose} title="Scan">
      <div className="mb-4">
        <Segmented
          aria-label="Scan type"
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
          <BarcodeScanner onDetected={handle} paused={!!busy || !!live || !!unknown} />
          {busy && (
            <p className="mt-3 flex items-center gap-2 text-sm text-ink-2" role="status">
              <Loader2 size={16} className="animate-spin" /> {busy}
            </p>
          )}
          {message && <p className="mt-3 text-sm text-danger" role="alert">{message}</p>}

          {unknown && !busy && (
            <div className="mt-3 rounded-2xl border border-line p-3">
              <p className="font-medium">New product</p>
              <p className="mt-0.5 text-xs text-ink-3">
                Barcode <span className="tabular-nums">{unknown}</span> isn’t in the free product databases (common for local brands). The barcode is
                saved with the item, so next time it opens straight away.
              </p>
              <input
                ref={photoRef}
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                onChange={(e) => {
                  void identify(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
              <div className="mt-3 grid grid-cols-2 gap-2">
                <Button
                  variant="primary"
                  disabled={!canIdentify}
                  onClick={() => photoRef.current?.click()}
                  title={canIdentify ? undefined : 'Needs a connected Google Sheet with AI scanning set up'}
                >
                  <Camera size={16} /> Photo of product
                </Button>
                <Button
                  onClick={() => {
                    onClose();
                    openItemForm({ draft: { barcode: unknown } });
                  }}
                >
                  <PenLine size={16} /> Type it in
                </Button>
              </div>
              {!canIdentify && (
                <p className="mt-2 text-xs text-ink-3">
                  Reading the product from a photo needs a connected Google Sheet with AI scanning. {AI_SETUP_HINT}
                </p>
              )}
              <button type="button" className="mt-1 w-full py-2.5 text-center text-xs text-ink-3" onClick={() => setUnknown(null)}>
                Scan another
              </button>
            </div>
          )}

          {live && (
            <div className="mt-3 rounded-2xl border border-line p-3">
              <div className="mb-3 flex items-center gap-3">
                <ItemThumb item={live} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{live.name}</p>
                  <p className="text-xs text-ink-3 tabular-nums">
                    {stockLabel(live)} in stock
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
                  {portionsOf(live) ? `Used ${usedLabel(live, tapAmount(live))}` : 'Used 1'}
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
              <button type="button" className="mt-1 w-full py-2.5 text-center text-xs text-ink-3" onClick={() => setFound(null)}>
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
            <Input
              value={manual}
              onChange={(e) => setManual(e.target.value)}
              placeholder="Or type a barcode…"
              aria-label="Barcode number"
              name="barcode"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              inputMode="numeric"
            />
            <Button type="submit" variant="soft" className="h-11 shrink-0" aria-label="Look up barcode">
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
            Take a photo and the AI reads the items and prices. You check the matches before anything is saved.
          </p>
          <Button variant="primary" size="lg" className="mt-5 w-full" onClick={onReceipt}>
            Continue
          </Button>
        </div>
      )}
    </Sheet>
  );
}

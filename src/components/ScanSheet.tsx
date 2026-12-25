import { useRef, useState } from 'react';
import { PenLine, Plus, ScanBarcode } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { commit, useApp } from '@/app/state';
import { sheetsRef, useSheets } from '@/app/sheets';
import { DotSpinner } from '@/components/Dots';
import { AI_SETUP_HINT, api } from '@/lib/api';
import { cleanCode, ownMatch } from '@/lib/barcode';
import { CATEGORIES } from '@/lib/categories';
import { lookupBarcode } from '@/lib/off';
import { guessCategory } from '@/lib/receipt';
import { portionsOf, stockLabel, usedLabel } from '@/lib/format';
import { tapAmount } from '@/lib/actions';
import { warmAi } from '@/lib/warm';
import type { Category, Item } from '@/lib/types';
import { BarcodeScanner, type ScannerHandle } from './BarcodeScanner';
import { ItemThumb, useQuickActions } from './ItemCard';
import { PhotoScanStage } from './ScanAnimation';
import { ShutterButton } from './ShutterButton';
import { toast } from './toast';
import { usePackPhoto } from './usePackPhoto';
import { Button, Input, Sheet } from './ui';

export function ScanSheet({ onClose }: { onClose: () => void }) {
  const { tables, config } = useApp();
  const { openItemForm } = useSheets();
  const navigate = useNavigate();
  const q = useQuickActions();
  const [manual, setManual] = useState('');
  const [found, setFound] = useState<Item | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  /** Barcode that no product database knows: the camera is waiting for a photo of the pack. */
  const [unknown, setUnknown] = useState<string | null>(null);
  const scanner = useRef<ScannerHandle>(null);
  const canIdentify = config.mode === 'sheets' && !!config.url && config.hasGemini !== false;

  const pack = usePackPhoto<{ name: string; brand?: string; category: Category; barcode: string }>({
    label: 'Reading the pack',
    doneLabel: (d) => `Found: ${d.name || 'product'}`,
    work: async (img) => {
      const barcode = unknown ?? '';
      const { product: p } = await api.identifyProduct({ url: config.url, passcode: config.passcode }, img.data, img.mime);
      const name = [p.name, p.size && !p.name.includes(p.size) ? p.size : ''].filter(Boolean).join(' ').trim();
      const category = (CATEGORIES.some((c) => c.id === p.category) ? p.category : guessCategory(name)) as Category;
      return { name, brand: p.brand || undefined, category, barcode };
    },
    onDone: (d, file) => {
      onClose();
      sheetsRef.current?.openItemForm({ draft: { ...d, photo: file } });
    },
  });

  const reset = () => {
    setFound(null);
    setUnknown(null);
    setMessage(null);
    pack.clear();
  };

  const handle = async (raw: string) => {
    const code = cleanCode(raw);
    if (!code || busy) return;
    reset();
    const own = ownMatch(code, tables.items, tables.foods);
    if (own.item) return setFound(own.item);
    if (own.food) {
      // Eaten before but never kept in stock: its name and photo are known already.
      onClose();
      return openItemForm({ draft: { name: own.food.name, category: guessCategory(own.food.name), imageUrl: own.food.photoUrl, barcode: code } });
    }
    setBusy(code);
    try {
      const info = await lookupBarcode(code);
      if (!info) {
        setUnknown(code);
        if (canIdentify) warmAi();
        return;
      }
      onClose();
      openItemForm({ draft: { name: info.name, brand: info.brand, imageUrl: info.imageUrl, category: info.category, barcode: code } });
    } catch {
      setUnknown(code);
      setMessage('No product database could be reached, so this one was not looked up.');
    } finally {
      setBusy(null);
    }
  };

  const live = found ? tables.items.find((i) => i.id === found.id) ?? found : null;
  const typeIn = () => {
    onClose();
    openItemForm({ draft: { barcode: unknown ?? undefined } });
  };

  return (
    <Sheet open onClose={onClose} title={unknown ? 'New product' : 'Scan barcode'}>
      {pack.busy ? (
        <>
          <PhotoScanStage photoUrl={pack.url} alt="Photo of the pack in dots" label="Reading the pack" maxHeight={300} />
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              toast('Reading in the background. Keep using Rumah.');
              onClose();
            }}
          >
            Keep using Rumah
          </Button>
        </>
      ) : (
        <BarcodeScanner ref={scanner} onDetected={(c) => void handle(c)} paused={!!busy || !!live} aim={unknown ? 'pack' : 'code'} />
      )}
      {busy && (
        <p className="mt-3 flex items-center justify-center gap-2 text-[15px] text-ink-2" role="status">
          <DotSpinner size={16} /> Looking up {busy}
        </p>
      )}
      {(message || pack.error) && (
        <p className="mt-3 text-[15px] text-warn" role="alert">
          {pack.error ?? message}
        </p>
      )}

      {unknown && !busy && !pack.busy && (
        <div className="mt-3">
          {canIdentify ? (
            <>
              <p className="text-center text-[15px] text-ink-2">
                {message ? 'Take' : 'The free databases do not have it. Take'} a photo of the front of the pack and Rumah fills in the rest.
              </p>
              <div className="mt-3 flex items-center justify-center">
                <ShutterButton label="Photo of the pack" onClick={() => void scanner.current?.snap().then((f) => f && pack.read(f))} />
              </div>
            </>
          ) : (
            <p className="text-center text-[15px] text-ink-2">The free databases do not have it. Reading it from a photo needs a connected Google Sheet. {AI_SETUP_HINT}</p>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            {pack.retry ? (
              <Button onClick={pack.retry}>Try the same photo</Button>
            ) : (
              <Button onClick={reset}>
                <ScanBarcode size={16} aria-hidden="true" /> Scan another
              </Button>
            )}
            <Button onClick={typeIn}>
              <PenLine size={16} aria-hidden="true" /> Type it in
            </Button>
          </div>
          <p className="mt-3 text-center text-[13px] text-ink-3">
            {unknown} is saved with it, so the next scan opens it at once.
          </p>
        </div>
      )}

      {live && (
        <div className="mt-3 rounded-2xl bg-muted p-4">
          <div className="mb-3 flex items-center gap-3">
            <ItemThumb item={live} />
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{live.name}</p>
              <p className="text-[13px] text-ink-3">{live.archived ? 'You put this away before' : `${stockLabel(live)} in stock`}</p>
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
            {live.archived ? (
              <Button onClick={reset}>Not this</Button>
            ) : (
              <Button onClick={() => q.used(live)} disabled={live.qty <= 0}>
                {portionsOf(live) ? `Used ${usedLabel(live, tapAmount(live))}` : 'Used 1'}
              </Button>
            )}
            <Button
              variant="primary"
              onClick={() => {
                onClose();
                if (live.archived) commit([{ t: 'upsert', table: 'items', row: { id: live.id, archived: false } }]);
                q.bought(live);
              }}
            >
              {live.archived ? 'Bought it again' : 'Bought'}
            </Button>
          </div>
          <button type="button" className="mt-1 min-h-11 w-full text-center text-[13px] text-ink-3" onClick={reset}>
            Scan another
          </button>
        </div>
      )}

      {!unknown && !pack.busy && (
        <>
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
              placeholder="Or type the number under the bars"
              aria-label="Barcode number"
              name="barcode"
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              inputMode="numeric"
            />
            <Button type="submit" variant="soft" className="h-11 shrink-0" aria-label="Look up barcode" disabled={!manual.trim() || !!busy}>
              <ScanBarcode size={18} aria-hidden="true" />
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
            <Plus size={16} aria-hidden="true" /> Add item without barcode
          </Button>
        </>
      )}
    </Sheet>
  );
}

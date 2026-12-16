import { useMemo, useRef, useState } from 'react';
import { Camera, Loader2, Receipt as ReceiptIcon } from 'lucide-react';
import { appStore, commit, useApp, useMe } from '@/app/state';
import { api } from '@/lib/api';
import { buyItem } from '@/lib/actions';
import { isoDate } from '@/lib/dates';
import { rm } from '@/lib/format';
import { newId, round } from '@/lib/ops';
import { guessCategory, matchItem, type ParsedReceipt } from '@/lib/receipt';
import type { Item, Op } from '@/lib/types';
import { Button, Field, Input, NumberInput, Select, Sheet } from './ui';
import { StoreInput } from './BuySheet';
import { toast } from './toast';

/** Downscale + JPEG-encode so uploads stay small and fast. Returns base64 without the data: prefix. */
export async function prepareImage(file: File, maxSide = 1600): Promise<{ data: string; mime: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const url = canvas.toDataURL('image/jpeg', 0.82);
  return { data: url.split(',')[1]!, mime: 'image/jpeg' };
}

interface Line {
  key: string;
  name: string;
  qty: number;
  unitPrice: number;
  /** item id, '__new' to create an item, or '__skip' for spending only. */
  target: string;
}

export function ReceiptSheet({ onClose }: { onClose: () => void }) {
  const { tables, config } = useApp();
  const me = useMe();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [store, setStore] = useState('');
  const [date, setDate] = useState(isoDate());
  const [printedTotal, setPrintedTotal] = useState<number | undefined>();

  const activeItems = useMemo(() => tables.items.filter((i) => !i.archived).sort((a, b) => a.name.localeCompare(b.name)), [tables.items]);
  const canParse = config.mode === 'sheets' && !!config.url;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const img = await prepareImage(file);
      const res = await api.parseReceipt({ url: config.url, passcode: config.passcode }, img.data, img.mime);
      applyParsed(res.receipt);
    } catch (e) {
      setError((e as Error).message || 'Could not read the receipt.');
    } finally {
      setBusy(false);
    }
  };

  const applyParsed = (r: ParsedReceipt) => {
    setStore(r.store ?? '');
    if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) setDate(r.date);
    setPrintedTotal(r.total);
    setLines(
      (r.items ?? []).map((l) => {
        const m = matchItem(l.name, activeItems);
        const qty = l.qty > 0 ? l.qty : 1;
        return {
          key: newId(),
          name: l.name,
          qty,
          unitPrice: l.unitPrice > 0 ? l.unitPrice : round(l.total / qty, 2),
          target: m ? m.item.id : '__new',
        };
      }),
    );
  };

  const update = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls?.map((l) => (l.key === key ? { ...l, ...patch } : l)) ?? null);

  const total = round((lines ?? []).reduce((s, l) => s + l.qty * l.unitPrice, 0), 2);

  const save = () => {
    if (!lines?.length) return;
    const receiptId = newId();
    const ctx = { memberId: me?.id };
    const ops: Op[] = [
      {
        t: 'upsert',
        table: 'receipts',
        row: { id: receiptId, store: store.trim(), date, total, itemCount: lines.length, memberId: me?.id },
      },
    ];
    const shopping = appStore.getState().tables.shopping;
    let added = 0;
    for (const l of lines) {
      const buy = { qty: l.qty, unitPrice: l.unitPrice, store: store.trim(), date, receiptId };
      if (l.target === '__skip') {
        ops.push({
          t: 'upsert',
          table: 'purchases',
          row: {
            id: newId(),
            name: l.name,
            category: guessCategory(l.name),
            qty: l.qty,
            unitPrice: l.unitPrice,
            total: round(l.qty * l.unitPrice, 2),
            store: store.trim(),
            date,
            receiptId,
            memberId: me?.id,
          },
        });
        continue;
      }
      let item: Item | undefined = tables.items.find((i) => i.id === l.target);
      if (!item) {
        item = {
          id: newId(),
          name: l.name,
          category: guessCategory(l.name),
          unit: 'pcs',
          qty: 0,
          lowThreshold: 0,
          useStep: 1,
          defaultStore: store.trim() || undefined,
          createdAt: new Date().toISOString(),
        };
        ops.push({ t: 'upsert', table: 'items', row: { ...item } as unknown as { id: string } });
        added++;
      }
      ops.push(...buyItem(item, buy, ctx, shopping));
    }
    commit(ops);
    toast(`Saved receipt: ${lines.length} items, ${rm(total)}${added ? ` (${added} new)` : ''}`);
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Scan receipt"
      footer={
        lines ? (
          <Button variant="primary" size="lg" className="w-full" onClick={save} disabled={!lines.length}>
            Save {lines.length} items · {rm(total)}
          </Button>
        ) : undefined
      }
    >
      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />

      {!lines && (
        <div className="py-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <ReceiptIcon size={26} />
          </div>
          {!canParse ? (
            <p className="mx-auto max-w-xs text-sm text-ink-2">
              Receipt reading runs through your Google Sheet&apos;s Apps Script with Gemini. Connect a Sheet in Settings and
              add <code>GEMINI_API_KEY</code> to the script properties first.
            </p>
          ) : (
            <>
              <p className="mx-auto max-w-xs text-sm text-ink-2">
                Lay the receipt flat in good light and fit the whole receipt in the photo.
              </p>
              {config.hasGemini === false && (
                <p className="mx-auto mt-2 max-w-xs text-xs text-warn">
                  Apps Script reported no GEMINI_API_KEY. Add it in Script Properties.
                </p>
              )}
              <Button variant="primary" size="lg" className="mt-5 w-full" disabled={busy} onClick={() => fileRef.current?.click()}>
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                {busy ? 'Reading receipt…' : 'Take or choose photo'}
              </Button>
            </>
          )}
          {error && <p className="mt-3 text-sm text-danger">{error}</p>}
        </div>
      )}

      {lines && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Store">
              <StoreInput value={store} onChange={setStore} />
            </Field>
            <Field label="Date">
              <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
          </div>
          {printedTotal != null && Math.abs(printedTotal - total) > 0.05 && (
            <p className="mb-3 rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn">
              The receipt total is {rm(printedTotal)} but the lines add up to {rm(total)}. Check the prices below.
            </p>
          )}
          <div className="space-y-2.5">
            {lines.map((l) => (
              <div key={l.key} className="rounded-2xl border border-line p-3">
                <Input value={l.name} onChange={(e) => update(l.key, { name: e.target.value })} className="mb-2 h-9 text-sm" />
                <div className="mb-2 grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                  <NumberInput value={l.qty} onChange={(n) => update(l.key, { qty: n ?? 0 })} className="h-9 text-sm" />
                  <NumberInput value={l.unitPrice} onChange={(n) => update(l.key, { unitPrice: n ?? 0 })} className="h-9 text-sm" />
                  <span className="w-20 text-right text-sm font-medium">{rm(l.qty * l.unitPrice)}</span>
                </div>
                <Select value={l.target} onChange={(e) => update(l.key, { target: e.target.value })} className="h-9 text-sm">
                  <option value="__new">+ Add as new item</option>
                  <option value="__skip">Spending only (don&apos;t track stock)</option>
                  <optgroup label="Match to existing item">
                    {activeItems.map((i) => (
                      <option key={i.id} value={i.id}>
                        {i.name}
                      </option>
                    ))}
                  </optgroup>
                </Select>
              </div>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => setLines(null)}>
            Retake photo
          </Button>
        </>
      )}
    </Sheet>
  );
}

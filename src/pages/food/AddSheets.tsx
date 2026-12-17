// Ways to add a meal besides typing: search, barcode and photo (AI).
import { useEffect, useRef, useState } from 'react';
import { Camera, ImagePlus, Sparkles } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { BarcodeScanner } from '@/components/BarcodeScanner';
import { Button, Field, Input, Sheet } from '@/components/ui';
import { aiEstimator, detectFoods } from '@/lib/food/ai';
import type { FoodRef } from '@/lib/food/model';
import { saveFoodOps } from '@/lib/food/ops';
import { foodToDraft, resolveFood } from '@/lib/food/scanDrafts';
import type { FoodRow } from '@/lib/food/types';
import { lookupBarcode } from '@/lib/food/webFood';
import type { Op } from '@/lib/types';
import { commit } from '@/app/state';
import { prepareImage } from '@/lib/photos';
import { FoodPicker } from './FoodPicker';
import { blankDraft, type ReviewState } from './ReviewSheet';
import { toRef, TZ } from './useFood';

interface Common {
  onClose: () => void;
  onReview: (r: ReviewState) => void;
  myFoods: FoodRef[];
}

export function SearchSheet({ onClose, onReview, myFoods }: Common) {
  return (
    <Sheet open onClose={onClose} title="Find a food">
      <FoodPicker
        myFoods={myFoods}
        autoFocus
        onPick={(f) => onReview({ drafts: [foodToDraft(f.name, f, 1, Date.now(), TZ)], source: 'manual' })}
      />
    </Sheet>
  );
}

export function BarcodeSheet({ onClose, onReview, memberId, foodRows }: Common & { memberId: string; foodRows: FoodRow[] }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function look(raw: string) {
    const c = raw.replace(/\D/g, '');
    if (busy) return;
    setCode(c);
    const saved = foodRows.find((f) => f.barcode === c);
    if (saved) {
      const ref = toRef(saved);
      onReview({ drafts: [foodToDraft(ref.name, ref, 1, Date.now(), TZ)], source: 'manual' });
      return;
    }
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    setMsg(null);
    try {
      const food = await lookupBarcode(c, ctl.signal);
      if (!food) {
        setMsg("This product isn't in the food database yet. You can enter it yourself.");
        return;
      }
      // Remember it with its barcode so the next scan works offline.
      const ops: Op[] = saveFoodOps(food, memberId, foodRows).map((o) => (o.t === 'upsert' ? { ...o, row: { ...o.row, barcode: c } } : o));
      commit(ops);
      onReview({ drafts: [foodToDraft(food.name, food, 1, Date.now(), TZ)], source: 'manual' });
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setMsg((e as Error).message || 'Lookup failed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title="Scan a barcode">
      <div className="overflow-hidden rounded-2xl bg-black">
        <BarcodeScanner onDetected={look} paused={busy || !!msg} />
      </div>
      <p className="mt-2 text-center text-xs text-ink-3">Point the camera at the barcode on the pack.</p>
      <div className="mt-4 flex items-end gap-2">
        <div className="flex-1">
          <Field label="Or type the number">
            <Input inputMode="numeric" value={code} placeholder="e.g. 9556001234567" onChange={(e) => { setCode(e.target.value); setMsg(null); }} />
          </Field>
        </div>
        <Button variant="primary" className="mb-3 h-11" disabled={busy || code.replace(/\D/g, '').length < 8} onClick={() => look(code)}>
          {busy ? 'Looking…' : 'Look up'}
        </Button>
      </div>
      {msg && (
        <div className="rounded-xl bg-muted p-3 text-sm text-ink-2">
          <p>{msg}</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setMsg(null)}>Scan again</Button>
            <Button size="sm" variant="primary" onClick={() => onReview({ drafts: [blankDraft(Date.now())], source: 'manual' })}>Enter it myself</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export function PhotoSheet({ onClose, onReview, myFoods }: Common) {
  const { config } = useApp();
  const cfg = remoteConfig();
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  async function run(file: File | undefined) {
    if (!file || !cfg) return;
    setErr(null);
    setBusy('Reading your photo…');
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const { data, mime } = await prepareImage(file, 1024, 0.85);
      const found = await detectFoods(cfg, data, mime);
      if (ctl.signal.aborted) return;
      if (!found.length) {
        setErr("I couldn't see any food in that photo. Try a closer shot, or type it instead.");
        return;
      }
      setBusy('Looking up calories…');
      const est = aiEstimator(cfg);
      const now = Date.now();
      const drafts = await Promise.all(
        found.map(async (f) => foodToDraft(f.name, await resolveFood(f.name, myFoods, ctl.signal, est), f.servings, now, TZ)),
      );
      if (!ctl.signal.aborted) onReview({ drafts, source: 'image', transcript: 'Photo: ' + found.map((f) => f.name).join(', ') });
    } catch (e) {
      if (!ctl.signal.aborted) setErr((e as Error).message || 'Photo scan failed. Try again.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <Sheet open onClose={onClose} title="Snap your meal">
      {!cfg ? (
        <p className="rounded-xl bg-muted p-3 text-sm text-ink-2">Connect your household Sheet in Settings to use photo AI.</p>
      ) : config.hasGemini === false ? (
        <p className="rounded-xl bg-muted p-3 text-sm text-ink-2">Photo AI needs a Gemini key added to your household Sheet's script settings.</p>
      ) : (
        <>
          <p className="mb-3 flex items-start gap-2 text-sm text-ink-2">
            <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" />
            Take a photo of your plate. AI will guess the foods and you can fix anything before saving.
          </p>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => run(e.target.files?.[0])} />
          <input ref={galRef} type="file" accept="image/*" hidden onChange={(e) => run(e.target.files?.[0])} />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" size="lg" disabled={!!busy} onClick={() => camRef.current?.click()}>
              <Camera size={18} /> Camera
            </Button>
            <Button variant="outline" size="lg" disabled={!!busy} onClick={() => galRef.current?.click()}>
              <ImagePlus size={18} /> Photos
            </Button>
          </div>
          {busy && <p className="mt-3 text-center text-sm text-ink-3">{busy}</p>}
          {err && <p className="mt-3 text-sm text-warn">{err}</p>}
        </>
      )}
    </Sheet>
  );
}

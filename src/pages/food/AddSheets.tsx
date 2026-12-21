// Ways to add a meal besides typing: search, barcode and photo (AI).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, ImagePlus, PencilLine, RotateCcw, Sparkles } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { sheetsRef } from '@/app/sheets';
import { BarcodeScanner } from '@/components/BarcodeScanner';
import { PhotoScanStage } from '@/components/ScanAnimation';
import { toast } from '@/components/toast';
import { Button, Field, Input, Sheet } from '@/components/ui';
import { AI_SETUP_HINT, api, friendlyAiError, isRetryableAiError, type RemoteConfig } from '@/lib/api';
import { scanFoodPhoto } from '@/lib/food/ai';
import { scanToDraft } from '@/lib/food/combined';
import type { FoodRef } from '@/lib/food/model';
import { saveFoodOps } from '@/lib/food/ops';
import { foodToDraft } from '@/lib/food/scanDrafts';
import type { FoodRow } from '@/lib/food/types';
import { lookupBarcode } from '@/lib/food/webFood';
import { dismissJob, startJob, useJob } from '@/lib/jobs';
import type { ParsedReceipt } from '@/lib/receipt';
import type { Op } from '@/lib/types';
import { commit } from '@/app/state';
import { prepareImage } from '@/lib/photos';
import { FoodPicker } from './FoodPicker';
import { StockMealSheet } from './StockMealSheet';
import type { Item } from '@/lib/types';
import { setPendingReview } from './pendingReview';
import { blankDraft, type ReviewState } from './ReviewSheet';
import { toRef, TZ } from './useFood';

interface Common {
  onClose: () => void;
  onReview: (r: ReviewState) => void;
  myFoods: FoodRef[];
}

export function SearchSheet({ onClose, onReview, myFoods }: Common) {
  const [eating, setEating] = useState<Item | null>(null);
  if (eating) return <StockMealSheet item={eating} onClose={onClose} />;
  return (
    <Sheet open onClose={onClose} title="Find a food">
      <FoodPicker
        myFoods={myFoods}
        onPick={(f) => onReview({ drafts: [foodToDraft(f.name, f, 1, Date.now(), TZ)], source: 'manual' })}
        onPickItem={setEating}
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
      <p className="mt-2 text-center text-[13px] text-ink-3">Point the camera at the barcode on the pack.</p>
      <div className="mt-4 flex items-end gap-2">
        <div className="flex-1">
          <Field label="Or type the number">
            <Input
              inputMode="numeric"
              name="barcode"
              autoComplete="off"
              enterKeyHint="search"
              className="tabular-nums"
              value={code}
              placeholder="e.g. 9556001234567…"
              onChange={(e) => { setCode(e.target.value); setMsg(null); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && !busy && code.replace(/\D/g, '').length >= 8) void look(code); }}
            />
          </Field>
        </div>
        <Button variant="primary" className="mb-3 h-11" disabled={busy || code.replace(/\D/g, '').length < 8} onClick={() => look(code)}>
          {busy ? 'Looking…' : 'Look up'}
        </Button>
      </div>
      {msg && (
        <div className="rounded-xl bg-muted p-3 text-[15px] text-ink-2">
          <p role="status">{msg}</p>
          <div className="mt-2 flex gap-2">
            <Button size="sm" variant="soft" onClick={() => setMsg(null)}>Scan again</Button>
            <Button size="sm" variant="primary" onClick={() => onReview({ drafts: [blankDraft(Date.now())], source: 'manual' })}>Enter it myself</Button>
          </div>
        </div>
      )}
    </Sheet>
  );
}

export function PhotoSheet({ onClose, onReview, myFoods, initialFile }: Common & { initialFile?: File | null }) {
  const { config } = useApp();
  const cfg = remoteConfig();
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const busy = job?.status === 'running';
  const [err, setErr] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const last = useRef<{ data: string; mime: string; file: File } | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(initialFile ?? null);
  const previewUrl = useMemo(() => (previewFile ? URL.createObjectURL(previewFile) : null), [previewFile]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  function read(img: { data: string; mime: string; file: File }) {
    if (!cfg) return;
    setErr(null);
    setRetryable(false);
    last.current = img;
    const { data, mime, file } = img;
    const foods = myFoods;
    setJobId(
      startJob<ScanResult>({
        label: 'Reading your photo',
        work: () => scanPhoto(cfg, data, mime, file, foods),
        doneLabel: (r) => (r.kind === 'receipt' ? 'Receipt ready' : r.kind === 'meal' ? `Meal ready: ${r.review.drafts[0]?.item ?? 'meal'}` : 'No food found. Tap Review to fill it in'),
        // Only used if this sheet was closed while the AI was reading.
        review: (r) => {
          if (r.kind === 'receipt') sheetsRef.current?.openReceipt({ parsed: r.parsed });
          else openOnFood(r.kind === 'meal' ? r.review : manualReview(file));
        },
        // The AI failed: "Review" opens the meal form to fill in by hand, with the photo kept.
        fallback: () => openOnFood(manualReview(file)),
      }),
    );
  }

  async function run(file: File | undefined) {
    if (!file || !cfg) return;
    setPreviewFile(file);
    setErr(null);
    setRetryable(false);
    try {
      // Small copy for the AI (fast upload); the original stays in memory for saving with the meal.
      const { data, mime } = await prepareImage(file, 1024, 0.75);
      read({ data, mime, file });
    } catch (e) {
      setErr((e as Error).message || 'Could not read the photo.');
    }
  }

  // A photo already taken from the round button's long-press menu: read it straight away.
  const startedWith = useRef<File | null>(null);
  useEffect(() => {
    if (!initialFile || startedWith.current === initialFile) return;
    startedWith.current = initialFile;
    void run(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  // Sheet still open when the job finishes: carry on straight away.
  useEffect(() => {
    if (!job || !jobId) return;
    if (job.status === 'done') {
      const r = job.result as ScanResult;
      dismissJob(jobId);
      setJobId(null);
      if (r.kind === 'meal') onReview(r.review);
      else if (r.kind === 'receipt') {
        onClose();
        sheetsRef.current?.openReceipt({ parsed: r.parsed });
      } else setErr("I couldn't see any food or receipt in that photo. Try a closer shot, or type it instead.");
    } else if (job.status === 'error') {
      setErr(friendlyAiError(job.error, 'Photo scan failed. Try again.'));
      setRetryable(isRetryableAiError(job.error) && !!last.current);
      dismissJob(jobId);
      setJobId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);

  return (
    <Sheet open onClose={onClose} title="Scan a photo">
      {!cfg ? (
        <p className="rounded-xl bg-muted p-3 text-[15px] text-ink-2">Connect your household Sheet in Settings to use photo AI.</p>
      ) : config.hasGemini === false ? (
        <p className="rounded-xl bg-muted p-3 text-[15px] text-ink-2">Photo AI is off. {AI_SETUP_HINT}</p>
      ) : (
        <>
          <p className="mb-3 flex items-start gap-2 text-[15px] text-ink-2">
            <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" />
            Snap your plate or a receipt. A meal is logged as one entry you can fix; a receipt opens the receipt check.
          </p>
          <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void run(e.target.files?.[0]); e.target.value = ''; }} />
          <input ref={galRef} type="file" accept="image/*" hidden onChange={(e) => { void run(e.target.files?.[0]); e.target.value = ''; }} />
          <div className="grid grid-cols-2 gap-2">
            <Button variant="primary" size="lg" disabled={busy} onClick={() => camRef.current?.click()}>
              <Camera size={18} /> Camera
            </Button>
            <Button variant="soft" size="lg" disabled={busy} onClick={() => galRef.current?.click()}>
              <ImagePlus size={18} /> Photos
            </Button>
          </div>
          {busy && (
            <div className="mt-3 overflow-hidden rounded-2xl bg-muted text-center text-[15px] text-ink-2">
              <PhotoScanStage photoUrl={previewUrl} alt="Photo being scanned" label="Reading your photo…" heightClass="h-64" />
              <div className="p-2">
                <Button size="sm" variant="ghost" onClick={() => { toast('Reading in the background. Keep using Rumah.'); onClose(); }}>
                  Keep using Rumah
                </Button>
              </div>
            </div>
          )}
          {err && <p role="alert" className="mt-3 text-[15px] text-warn">{err}</p>}
          {err && !busy && last.current && (
            <div className="mt-2 flex flex-wrap gap-2">
              {retryable && (
                <Button variant="soft" onClick={() => last.current && read(last.current)}>
                  <RotateCcw size={16} /> Try again
                </Button>
              )}
              <Button variant="soft" onClick={() => last.current && onReview(manualReview(last.current.file))}>
                <PencilLine size={16} /> Fill in myself
              </Button>
            </div>
          )}
          <button
            type="button"
            className="mt-4 min-h-11 w-full text-center text-[13px] text-ink-3"
            onClick={() => { onClose(); sheetsRef.current?.openReceipt(); }}
          >
            Scanning a shopping receipt? Open the receipt scanner
          </button>
        </>
      )}
    </Sheet>
  );
}

type ScanResult =
  | { kind: 'meal'; review: ReviewState }
  | { kind: 'receipt'; parsed: ParsedReceipt }
  | { kind: 'none' };

/** An empty meal to fill in by hand, keeping the photo that was taken (for when the AI can't read it). */
function manualReview(photo: File): ReviewState {
  return { drafts: [{ ...blankDraft(Date.now()), photo }], source: 'image', transcript: 'Photo (filled in by hand)' };
}

/** Show a review on the Food page (used when the photo sheet was closed while the AI was reading). */
function openOnFood(r: ReviewState) {
  setPendingReview(r);
  if (location.hash.replace(/\/$/, '') !== '#/food') location.hash = '#/food';
}

/** One AI call decides meal vs receipt; a receipt then gets the full receipt reader. */
async function scanPhoto(cfg: RemoteConfig, data: string, mime: string, file: Blob, myFoods: FoodRef[]): Promise<ScanResult> {
  const scan = await scanFoodPhoto(cfg, data, mime);
  if (scan.kind === 'receipt') {
    const { receipt } = await api.parseReceipt(cfg, data, mime);
    return { kind: 'receipt', parsed: receipt };
  }
  if (scan.kind === 'none') return { kind: 'none' };
  const draft = { ...scanToDraft(scan, myFoods, Date.now(), TZ), photo: file };
  return { kind: 'meal', review: { drafts: [draft], source: 'image', transcript: 'Photo: ' + draft.item } };
}

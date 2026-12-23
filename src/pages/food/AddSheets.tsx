// Ways to add a meal besides typing: search, recipe, barcode and photo (AI).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChefHat, PencilLine, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { sheetsRef } from '@/app/sheets';
import { BarcodeScanner } from '@/components/BarcodeScanner';
import { LiveCamera } from '@/components/LiveCamera';
import { PhotoScanStage } from '@/components/ScanAnimation';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, Empty, Field, Input, Sheet } from '@/components/ui';
import { AI_SETUP_HINT, api, friendlyAiError, isRetryableAiError, type RemoteConfig } from '@/lib/api';
import { scanFoodPhoto } from '@/lib/food/ai';
import { scanToDraft } from '@/lib/food/combined';
import { useEnergy } from '@/lib/food/energy';
import type { FoodRef } from '@/lib/food/model';
import { saveFoodOps } from '@/lib/food/ops';
import { foodToDraft } from '@/lib/food/scanDrafts';
import type { FoodRow } from '@/lib/food/types';
import { lookupBarcode } from '@/lib/food/webFood';
import { dismissJob, startJob, useJob } from '@/lib/jobs';
import type { ParsedReceipt } from '@/lib/receipt';
import { buildSampleRecipes } from '@/lib/seed';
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

export function RecipeSheet({
  onClose,
  onReview,
  myFoods,
  memberId,
}: Common & { memberId: string }) {
  const nav = useNavigate();
  const en = useEnergy();
  const recipes = useMemo(() => myFoods.filter((f) => f.ingredients && f.ingredients.length > 0), [myFoods]);

  useEffect(() => {
    if (recipes.length > 0) return;
    try {
      if (localStorage.getItem('rumah.seededRecipes.v1')) return;
      localStorage.setItem('rumah.seededRecipes.v1', '1');
    } catch {
      return;
    }
    const samples = buildSampleRecipes(memberId);
    commit(samples.map((r) => ({ t: 'upsert' as const, table: 'foods' as const, row: { ...r } })));
  }, [recipes.length, memberId]);

  return (
    <Sheet open onClose={onClose} title="Log from my recipes">
      {recipes.length === 0 ? (
        <Empty
          icon={<ChefHat size={28} />}
          title="No recipes yet"
          body="Load sample Malaysian recipes or build your own in Recipes & my foods."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button
                variant="primary"
                onClick={() => {
                  const samples = buildSampleRecipes(memberId);
                  commitWithUndo(
                    samples.map((r) => ({ t: 'upsert' as const, table: 'foods' as const, row: { ...r } })),
                    `Added ${samples.length} sample recipes`,
                  );
                }}
              >
                <ChefHat size={16} /> Load sample recipes
              </Button>
              <Button
                variant="soft"
                onClick={() => {
                  onClose();
                  nav('/food/library');
                }}
              >
                <Plus size={16} /> Build a recipe
              </Button>
            </div>
          }
        />
      ) : (
        <div className="space-y-2.5">
          <ul className="divide-y divide-line overflow-hidden rounded-2xl bg-muted">
            {recipes.map((r) => (
              <li key={r.key}>
                <button
                  type="button"
                  onClick={() => onReview({ drafts: [foodToDraft(r.name, r, 1, Date.now(), TZ)], source: 'manual' })}
                  className="flex min-h-14 w-full items-center gap-3 px-4 py-2.5 text-left active:bg-line/50"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent">
                    <ChefHat size={20} strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-medium text-ink">{r.name}</p>
                    <p className="truncate text-xs text-ink-3 tabular-nums">
                      {r.serving} · P {r.proteinG}g · C {r.carbsG}g · F {r.fatG}g
                    </p>
                  </div>
                  <span className="shrink-0 text-[15px] font-semibold tabular-nums text-ink">{en.fmt(r.kcal)}</span>
                </button>
              </li>
            ))}
          </ul>
          <Button
            variant="soft"
            className="w-full"
            onClick={() => {
              onClose();
              nav('/food/library');
            }}
          >
            <ChefHat size={16} /> Manage recipes
          </Button>
        </div>
      )}
    </Sheet>
  );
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
      <p className="mb-3 flex items-start gap-2 text-[15px] text-ink-2">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" />
        Snap your plate or a receipt. A meal is logged as one entry you can fix; a receipt opens the receipt check.
      </p>
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void run(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={galRef} type="file" accept="image/*" hidden onChange={(e) => { void run(e.target.files?.[0]); e.target.value = ''; }} />
      {!busy && (
        <LiveCamera
          target="plate"
          onCapture={(file) => void run(file)}
          onGallery={() => galRef.current?.click()}
          onNativeCamera={() => camRef.current?.click()}
          hint="Center your plate inside the circle and tap the shutter."
          disabled={busy || !cfg || config.hasGemini === false}
        />
      )}
      {!cfg ? (
        <p className="mt-3 rounded-xl bg-muted p-3 text-center text-[13px] text-ink-2">Connect your household Sheet in Settings to use photo AI.</p>
      ) : config.hasGemini === false ? (
        <p className="mt-3 rounded-xl bg-muted p-3 text-center text-[13px] text-ink-2">Photo AI is off. {AI_SETUP_HINT}</p>
      ) : null}
      {busy && (
        <div className="mx-auto mt-3 max-w-[300px] overflow-hidden rounded-[22px] bg-muted text-center text-[15px] text-ink-2">
          <PhotoScanStage photoUrl={previewUrl} alt="Photo being scanned" label="Reading your photo…" heightClass="aspect-[3/4] w-full" />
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

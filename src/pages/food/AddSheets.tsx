// Ways to add a meal besides typing: search, recipe, barcode and photo (AI).
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Camera, ChefHat, PencilLine, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { appStore, currentMemberId, remoteConfig, useApp } from '@/app/state';
import { sheetsRef } from '@/app/sheets';
import { BarcodeScanner, type ScannerHandle } from '@/components/BarcodeScanner';
import { DotSpinner } from '@/components/Dots';
import { LiveCamera } from '@/components/LiveCamera';
import { PhotoScanStage } from '@/components/ScanAnimation';
import { ShutterButton } from '@/components/ShutterButton';
import { usePackPhoto } from '@/components/usePackPhoto';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, Empty, Field, Input, Sheet } from '@/components/ui';
import { AI_SETUP_HINT, friendlyAiError, type RemoteConfig } from '@/lib/api';
import { cleanCode, ownMatch } from '@/lib/barcode';
import { estimateFood, scanFoodPhoto } from '@/lib/food/ai';
import { scanFixes, scanHints } from '@/lib/food/scanMemory';
import { readLabel } from '@/lib/food/label';
import { scanToDraft } from '@/lib/food/combined';
import { useEnergy } from '@/lib/food/energy';
import type { FoodRef } from '@/lib/food/model';
import { saveFoodOps } from '@/lib/food/ops';
import { foodToDraft } from '@/lib/food/scanDrafts';
import type { FoodRow } from '@/lib/food/types';
import { lookupBarcode } from '@/lib/food/webFood';
import { dismissJob, startJob, useJob } from '@/lib/jobs';
import type { SentPhoto } from '@/lib/inbox';
import { warmAi } from '@/lib/warm';
import type { ParsedReceipt } from '@/lib/receipt';
import { readReceipt } from '@/lib/receiptScan';
import { buildSampleRecipes } from '@/lib/seed';
import { commit } from '@/app/state';
import { EMPTY_PHOTO, prepareImage } from '@/lib/photos';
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
                    <p className="truncate text-xs text-ink-3">
                      {r.serving}, P {r.proteinG}g, C {r.carbsG}g, F {r.fatG}g
                    </p>
                  </div>
                  <span className="shrink-0 text-[15px] font-semibold text-ink">{en.fmt(r.kcal)}</span>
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
  const { tables, config } = useApp();
  const cfg = remoteConfig();
  const canRead = !!cfg && config.hasGemini !== false;
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  /** Not in any database: the camera is waiting for a photo of the nutrition label. */
  const [unknown, setUnknown] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [eating, setEating] = useState<Item | null>(null);
  const abort = useRef<AbortController | null>(null);
  const scanner = useRef<ScannerHandle>(null);
  useEffect(() => () => abort.current?.abort(), []);

  /** Kept with its barcode, so the next scan works at once and without a connection. */
  const keep = (food: FoodRef, c: string) => {
    commit(saveFoodOps(food, memberId, foodRows).map((o) => (o.t === 'upsert' ? { ...o, row: { ...o.row, barcode: c } } : o)));
    const review: ReviewState = { drafts: [foodToDraft(food.name, food, 1, Date.now(), TZ)], source: 'manual' };
    return review;
  };

  const label = usePackPhoto<{ food: FoodRef | null; code: string }>({
    label: 'Reading the label',
    doneLabel: (r) => (r.food ? `Label read: ${r.food.name}` : 'The label could not be read'),
    maxSide: 1280,
    work: async (img) => ({ food: await readLabel(cfg!, img, unknown ?? ''), code: unknown ?? '' }),
    onDone: (r) => {
      if (r.food) {
        const review = keep(r.food, r.code);
        if (open.current) onReview(review);
        else openOnFood(review);
      } else {
        label.clear();
        setMsg('No calories could be read from that. Try closer, with the whole table in view.');
      }
    },
  });
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => {
      open.current = false;
    };
  }, []);

  const reset = () => {
    setUnknown(null);
    setMsg(null);
    label.clear();
  };

  async function look(raw: string) {
    const c = cleanCode(raw);
    if (busy) return;
    reset();
    setCode(c);
    const own = ownMatch(c, tables.items, foodRows);
    if (own.food) {
      const ref = toRef(own.food);
      onReview({ drafts: [foodToDraft(ref.name, ref, 1, Date.now(), TZ)], source: 'manual' });
      return;
    }
    // In the cupboard already: eat it from stock.
    if (own.item && !own.item.archived && own.item.qty > 0) return setEating(own.item);
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(true);
    try {
      const food = await lookupBarcode(c, ctl.signal);
      if (food) return onReview(keep(food, c));
      setUnknown(c);
      if (canRead) warmAi();
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      setUnknown(c);
      setMsg(navigator.onLine ? 'The food database did not answer.' : 'You are offline, so this could not be looked up.');
    } finally {
      setBusy(false);
    }
  }

  if (eating) return <StockMealSheet item={eating} onClose={onClose} />;
  return (
    <Sheet open onClose={onClose} title={unknown ? 'New food' : 'Scan a barcode'}>
      {label.busy ? (
        <PhotoScanStage photoUrl={label.url} alt="Photo of the label in dots" label="Reading the label" maxHeight={300} />
      ) : (
        <BarcodeScanner ref={scanner} onDetected={(c) => void look(c)} paused={busy} aim={unknown ? 'pack' : 'code'} />
      )}
      {busy && (
        <p role="status" className="mt-3 flex items-center justify-center gap-2 text-[15px] text-ink-2">
          <DotSpinner size={16} /> Looking up {code}
        </p>
      )}
      {(msg || label.error) && <p role="alert" className="mt-3 text-center text-[15px] text-warn">{label.error ?? msg}</p>}
      {unknown && !busy && !label.busy && (
        <div className="mt-3">
          <p className="text-center text-[15px] text-ink-2">
            {canRead ? `${msg ? '' : 'The food database does not have it. '}Take a photo of the nutrition table on the pack and Rumah copies the numbers.` : 'The food database does not have it. Type it in once and Rumah remembers it.'}
          </p>
          {canRead && (
            <div className="mt-3">
              <ShutterButton label="Photo of the nutrition table" onClick={() => void scanner.current?.snap().then((f) => f && label.read(f))} />
            </div>
          )}
          <div className="mt-3 grid grid-cols-2 gap-2">
            {label.retry ? <Button onClick={label.retry}>Try the same photo</Button> : <Button onClick={reset}>Scan another</Button>}
            <Button onClick={() => onReview({ drafts: [blankDraft(Date.now())], source: 'manual' })}>Enter it myself</Button>
          </div>
        </div>
      )}
      {!unknown && !label.busy && (
        <form
          className="mt-4 flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && code.replace(/\D/g, '').length >= 8) void look(code);
          }}
        >
          <div className="flex-1">
            <Field label="Or type the number under the bars">
              <Input inputMode="numeric" name="barcode" autoComplete="off" enterKeyHint="search" value={code} placeholder="9556001234567" onChange={(e) => setCode(e.target.value)} />
            </Field>
          </div>
          <Button type="submit" variant="primary" className="mb-3 h-11" disabled={busy || code.replace(/\D/g, '').length < 8}>
            Look up
          </Button>
        </form>
      )}
    </Sheet>
  );
}

export function PhotoSheet({ onClose, onReview, myFoods, initialFile, sent }: Common & { initialFile?: File | null; /** The photo came from the iPhone Shortcut. */ sent?: SentPhoto }) {
  const { config } = useApp();
  const cfg = remoteConfig();
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const busy = job?.status === 'running';
  const [err, setErr] = useState<string | null>(null);
  /** The reader found nothing at first and looks again. */
  const [again, setAgain] = useState(false);
  /** What was eaten, typed because the photo could not be read. */
  const [typed, setTyped] = useState('');
  const [naming, setNaming] = useState(false);
  const last = useRef<{ data: string; mime: string; file: File } | null>(null);
  const [previewFile, setPreviewFile] = useState<File | null>(initialFile ?? null);
  const previewUrl = useMemo(() => (previewFile ? URL.createObjectURL(previewFile) : null), [previewFile]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const camRef = useRef<HTMLInputElement>(null);
  const galRef = useRef<HTMLInputElement>(null);

  function read(img: { data: string; mime: string; file: File }) {
    if (!cfg) return;
    setErr(null);
    setAgain(false);
    last.current = img;
    const { data, mime, file } = img;
    const foods = myFoods;
    setJobId(
      startJob<ScanResult>({
        label: 'Reading your photo',
        work: () => scanPhoto(cfg, data, mime, file, foods, sent, () => setAgain(true)),
        doneLabel: (r) => (r.kind === 'receipt' ? 'Receipt ready' : r.kind === 'meal' ? `Meal ready: ${r.review.drafts[0]?.item ?? 'meal'}` : 'No food found. Tap Review to fill it in'),
        // Only used if this sheet was closed while the AI was reading.
        review: (r) => {
          if (r.kind === 'receipt') sheetsRef.current?.openReceipt({ parsed: r.parsed, file: r.file, sent });
          else openOnFood(r.kind === 'meal' ? r.review : manualReview(file, sent));
        },
        // The AI failed: "Review" opens the meal form to fill in by hand, with the photo kept.
        fallback: () => openOnFood(manualReview(file, sent)),
      }),
    );
  }

  async function run(file: File | undefined) {
    if (!file || !cfg) return;
    setPreviewFile(file);
    setErr(null);
    try {
      // Small copy for the AI (fast upload); the original stays in memory for saving with the meal.
      const { data, mime, empty } = await prepareImage(file, 1024, 0.75);
      if (empty) {
        last.current = null;
        return setErr(EMPTY_PHOTO);
      }
      read({ data, mime, file });
    } catch (e) {
      setErr((e as Error).message || 'Could not read the photo.');
    }
  }

  /** The person says what it is: same check screen, with the photo kept and the calories looked up. */
  async function nameIt() {
    const name = typed.trim();
    const shot = last.current;
    if (!name || !shot || naming) return;
    setNaming(true);
    onReview({ drafts: [await namedDraft(cfg, name, shot.file, myFoods, sent)], source: 'image', transcript: 'Photo: ' + name, sent });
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
        sheetsRef.current?.openReceipt({ parsed: r.parsed, file: r.file, sent });
      } else setErr(`${r.seen ? `I looked twice and only saw this: ${r.seen}.` : 'I looked twice and could not make out any food.'}`);
    } else if (job.status === 'error') {
      setErr(friendlyAiError(job.error, 'Photo scan failed. Try again.'));
      dismissJob(jobId);
      setJobId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);

  /** The photo could not be read: it stays on the screen, with ways on from here instead of the camera. */
  const stuck = !busy && !!err && !!last.current;

  return (
    <Sheet open onClose={onClose} title="Scan a photo">
      {!stuck && <p className="mb-3 flex items-start gap-2 text-[15px] text-ink-2">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-accent" />
        Snap your plate or a receipt. A meal is logged as one entry you can fix; a receipt opens the receipt check.
      </p>}
      <input ref={camRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { void run(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={galRef} type="file" accept="image/*" hidden onChange={(e) => { void run(e.target.files?.[0]); e.target.value = ''; }} />
      {!busy && !stuck && (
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
        <div className="mx-auto mt-1 max-w-[320px] text-center">
          <PhotoScanStage photoUrl={previewUrl} alt="Your photo in dots" label={again ? 'Looking closer' : 'Reading your photo'} maxHeight={400} />
          <div className="p-1">
            <Button size="sm" variant="ghost" onClick={() => { toast('Reading in the background. Keep using Rumah.'); onClose(); }}>
              Keep using Rumah
            </Button>
          </div>
        </div>
      )}
      {stuck && previewUrl && <img src={previewUrl} alt="The photo you took" className="mx-auto max-h-[34dvh] w-auto max-w-full rounded-2xl object-contain" />}
      {err && <p role="alert" className="mt-3 text-[15px] text-ink-2">{err}</p>}
      {stuck && (
        <form
          className="mt-4"
          onSubmit={(e) => {
            e.preventDefault();
            void nameIt();
          }}
        >
          <label htmlFor="photo-name" className="text-[17px] font-semibold text-ink">
            What did you eat?
          </label>
          <div className="mt-2 flex gap-2">
            <Input id="photo-name" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Nasi lemak ayam" enterKeyHint="done" autoComplete="off" className="min-w-0 flex-1" />
            <Button type="submit" variant="filled" disabled={!typed.trim() || naming}>
              {naming ? <DotSpinner size={16} /> : 'Use this'}
            </Button>
          </div>
          <p className="mt-2 text-[13px] text-ink-3">Your photo is kept and the calories are looked up.</p>
        </form>
      )}
      {stuck && (
        <div className="mt-4 flex flex-wrap gap-2">
          <Button variant="soft" onClick={() => last.current && read(last.current)}>
            <RotateCcw size={16} /> Try again
          </Button>
          <Button variant="soft" onClick={() => last.current && onReview(manualReview(last.current.file, sent))}>
            <PencilLine size={16} /> Fill in myself
          </Button>
          <Button
            variant="soft"
            onClick={() => {
              last.current = null;
              setPreviewFile(null);
              setErr(null);
            }}
          >
            <Camera size={16} /> Another photo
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
  | { kind: 'receipt'; parsed: ParsedReceipt; file: File }
  | { kind: 'none'; seen?: string };

/** A meal from its name alone: calories from the known foods, else asked from the AI. */
async function namedDraft(cfg: RemoteConfig | null, name: string, photo: File, myFoods: FoodRef[], sent?: SentPhoto) {
  const { meals } = appStore.getState().tables;
  const fixes = scanFixes(meals, currentMemberId() ?? '');
  const make = (f?: FoodRef | null) =>
    scanToDraft(
      { kind: 'meal', mealName: name, priceSen: null, items: [{ name, servings: 1, kcal: f?.kcal ?? null, proteinG: f?.proteinG ?? null, carbsG: f?.carbsG ?? null, fatG: f?.fatG ?? null, ...(f?.servingG ? { grams: f.servingG } : {}) }] },
      myFoods,
      sent?.at ?? Date.now(),
      TZ,
      fixes,
    );
  let draft = make();
  // A slow answer is not worth waiting for: the numbers can be typed on the next screen.
  if (draft.meal?.kcal == null && cfg)
    draft = make(await Promise.race([estimateFood(cfg, name).catch(() => null), new Promise<null>((r) => setTimeout(r, 15_000, null))]));
  return { ...draft, photo };
}

/** An empty meal to fill in by hand, keeping the photo that was taken (for when the AI can't read it). */
function manualReview(photo: File, sent?: SentPhoto): ReviewState {
  return { drafts: [{ ...blankDraft(sent?.at ?? Date.now()), photo }], source: 'image', transcript: 'Photo (filled in by hand)', sent };
}

/** Show a review on the Food page (used when the photo sheet was closed while the AI was reading). */
function openOnFood(r: ReviewState) {
  setPendingReview(r);
  if (location.hash.replace(/\/$/, '') !== '#/food') location.hash = '#/food';
}

/** One AI call decides meal vs receipt; a receipt then gets the full receipt reader. */
async function scanPhoto(cfg: RemoteConfig, data: string, mime: string, file: File, myFoods: FoodRef[], sent?: SentPhoto, onAgain?: () => void): Promise<ScanResult> {
  const { meals, items } = appStore.getState().tables;
  const me = currentMemberId() ?? '';
  const scan = await scanFoodPhoto(cfg, data, mime, scanHints(meals, me, Date.now()), onAgain);
  if (scan.kind === 'receipt') {
    // Small print needs a sharper copy than a plate does.
    const parsed = await readReceipt(cfg, await prepareImage(file, 1400, 0.75), items);
    return { kind: 'receipt', parsed, file };
  }
  if (scan.kind === 'none') return { kind: 'none', seen: scan.seen };
  const read = { ...scanToDraft(scan, myFoods, sent?.at ?? Date.now(), TZ, scanFixes(meals, me)), photo: file };
  // It knows the dish but gave no numbers: look those up by name.
  const draft = read.meal?.kcal == null ? await namedDraft(cfg, read.item, file, myFoods, sent) : read;
  return { kind: 'meal', review: { drafts: [draft], source: 'image', transcript: 'Photo: ' + draft.item, sent } };
}

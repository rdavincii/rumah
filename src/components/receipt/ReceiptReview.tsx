// The one receipt screen. Every receipt scan (Money + tap / hold, Home scan, Food) opens this:
// photo -> read (scan animation) -> review the lines in three groups, Groceries / Meals / Other ->
// one Save. Saving writes ONE spend for the whole receipt with its lines, restocks the groceries,
// logs the meals with their prices and ticks the shopping list, all in one commitWithUndo.
// Pure planning lives in src/lib/receiptSave.ts; matching / discounts / duplicates in src/lib/receipt.ts.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Camera, Check, ChevronRight, Images, Link2, Loader2, MoreHorizontal, RotateCcw } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { sheetsRef } from '@/app/sheets';
import { useKnownStores } from '@/components/BuySheet';
import { PaymentMethodInput } from '@/components/PaymentInput';
import { commitWithUndo, toast } from '@/components/toast';
import { Badge, DateTimeInput, NumberInput, Select, Sheet, cx } from '@/components/ui';
import { AI_SETUP_HINT, api, friendlyAiError, isRetryableAiError } from '@/lib/api';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { formatDate } from '@/lib/dates';
import { estimateFood } from '@/lib/food/ai';
import { useEnergy } from '@/lib/food/energy';
import { mergeTyped } from '@/lib/food/fromReceipt';
import { formatRM } from '@/lib/food/money';
import { dayKey, toFormFields } from '@/lib/food/time';
import type { SpendScope } from '@/lib/food/types';
import { dismissJob, startJob, useJob } from '@/lib/jobs';
import { newId } from '@/lib/ops';
import { attachPhotoTo, prepareImage } from '@/lib/photos';
import { priceChangeNote } from '@/lib/priceHistory';
import { findDuplicateReceipt, similarity, type DuplicateReceipt, type ParsedReceipt } from '@/lib/receipt';
import {
  buildDraftLines,
  defaultReceiptCategory,
  linesSen,
  otherLine,
  planReceiptSave,
  toReviewLines,
  type DraftLine,
  type ReceiptGroup,
} from '@/lib/receiptSave';
import { PhotoSourceSheet } from '@/pages/food/PhotoSourceSheet';
import { toRef } from '@/pages/food/useFood';
import { scanDishPhoto } from '@/pages/money/dishPhoto';
import { countUp } from '@/pages/money/entryHelpers';
import { ReceiptMeals, type ReceiptMealRow } from '@/pages/money/ReceiptMeals';
import { TZ, useBudgetCheck, withAlert } from '@/pages/money/shared';

export interface ReceiptOpenOpts {
  /** A photo to read straight away (e.g. Money's press and hold). Without it the screen asks for one. */
  file?: File;
  /** Already read (job tray "Review"): skip reading. */
  parsed?: ParsedReceipt;
  /** A meal that's already logged: link it to its receipt line instead of logging a new meal. */
  linkMealId?: string;
  /** Where it was opened (tint follows the tab; Money / Food default the spend to Just me). */
  from?: 'money' | 'home' | 'food';
  /** Who the spend is for. Default: Household for groceries or from Home, Just me otherwise. */
  scope?: SpendScope;
}

type Row = DraftLine & Omit<ReceiptMealRow, keyof DraftLine>;
type Phase = 'pick' | 'reading' | 'review' | 'error';

/** Scan animation (the same as Money's): shimmer + scan line over the photo, off for reduced motion. */
const SCAN_CSS = `
@keyframes rr-scanline { from { transform: translateY(0); } to { transform: translateY(calc(var(--rr-h, 192px) - 3px)); } }
.rr-scanline { animation: rr-scanline 1.5s ease-in-out infinite alternate; }
@keyframes rr-shimmer { from { transform: translateY(-100%); } to { transform: translateY(100%); } }
.rr-shimmer { animation: rr-shimmer 1.5s ease-in-out infinite alternate; }
@keyframes rr-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
.rr-in { animation: rr-in 0.32s ease-out both; }
@media (prefers-reduced-motion: reduce) { .rr-scanline, .rr-shimmer { animation: none !important; } .rr-shimmer { display: none; } .rr-in { animation: rr-fade 0.2s ease-out both; } }
@keyframes rr-fade { from { opacity: 0; } to { opacity: 1; } }
`;

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const GROUP_LABEL: Record<ReceiptGroup, string> = { grocery: 'Groceries', meal: 'Meals', other: 'Other' };

/** The total counting up from 0 when the receipt arrives (then it follows edits exactly). */
function useCountUp(target: number, run: boolean): number {
  const [shown, setShown] = useState(target);
  const done = useRef(false);
  useEffect(() => {
    if (!run) return;
    if (done.current || reducedMotion()) {
      done.current = true;
      setShown(target);
      return;
    }
    done.current = true;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = (now - t0) / 700;
      if (t >= 1) return setShown(target);
      setShown(countUp(target, t));
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, run]);
  return shown;
}

function GroupHeader({ children, sen }: { children: ReactNode; sen?: number }) {
  return (
    <div className="mb-1.5 mt-5 flex items-baseline justify-between px-4">
      <h3 className="text-[13px] font-medium text-ink-3">{children}</h3>
      {sen != null && <span className="text-[13px] tabular-nums text-ink-3">{formatRM(sen)}</span>}
    </div>
  );
}

/** An iOS action sheet (as on Money's scan button). */
function ActionSheet({ title, actions, onClose }: { title?: string; actions: { label: string; run: () => void; destructive?: boolean }[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title ?? 'Options'}>
      <div className="animate-fade absolute inset-0 bg-black/40" onClick={onClose} />
      <div className="animate-sheet pb-safe relative w-full max-w-lg px-2 pb-2">
        <div className="divide-y divide-line overflow-hidden rounded-[14px] bg-surface">
          {title && <p className="px-4 py-3 text-center text-[13px] text-ink-3">{title}</p>}
          {actions.map((a) => (
            <button
              key={a.label}
              type="button"
              onClick={() => {
                onClose();
                a.run();
              }}
              className={cx('h-14 w-full px-4 text-[20px] active:bg-muted', a.destructive ? 'text-danger' : 'text-accent')}
            >
              {a.label}
            </button>
          ))}
        </div>
        <button type="button" onClick={onClose} className="mt-2 h-14 w-full rounded-[14px] bg-surface text-[20px] font-semibold text-accent active:bg-muted">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ReceiptReview({ file, parsed, linkMealId, from = 'home', scope: scopeIn, onClose }: ReceiptOpenOpts & { onClose: () => void }) {
  const { tables, config } = useApp();
  const me = useMe();
  const memberId = me?.id ?? '';
  const en = useEnergy();
  const stores = useKnownStores();
  const cats = useExpenseCategories().list;
  const checkBudget = useBudgetCheck();
  const cfg = config.mode === 'sheets' && config.url ? { url: config.url, passcode: config.passcode } : null;
  const keepPhotos = tables.foodProfiles.find((p) => p.id === memberId)?.keepMealPhotos !== false;

  const [open, setOpen] = useState(true);
  const [phase, setPhase] = useState<Phase>(parsed ? 'review' : file ? 'reading' : 'pick');
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  const lastImg = useRef<{ data: string; mime: string } | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const [elapsed, setElapsed] = useState(0);
  const takeRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<Row[]>([]);
  const [store, setStore] = useState('');
  const [date, setDate] = useState(() => dayKey(Date.now(), TZ));
  const [time, setTime] = useState(() => toFormFields(Date.now(), TZ).time || '12:00');
  const [timeFromReceipt, setTimeFromReceipt] = useState(false);
  const [printed, setPrinted] = useState<number | undefined>();
  const [payment, setPayment] = useState('');
  // Who it's for: picked, or Household for a grocery receipt / from Home, Just me otherwise.
  const [scopePick, setScope] = useState<SpendScope | null>(scopeIn ?? null);
  const [category, setCategory] = useState<string>('');
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [pickFor, setPickFor] = useState<string | null>(null);
  const [linkAsk, setLinkAsk] = useState(false);
  const [dup, setDup] = useState<DuplicateReceipt | null>(null);
  const [photoAsk, setPhotoAsk] = useState<{ ids: string[]; name: string } | null>(null);
  const seq = useRef(0);
  const dishSeq = useRef<Record<string, number>>({});
  const urls = useRef<Set<string>>(new Set());

  useEffect(
    () => () => {
      seq.current++;
      urls.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );

  const items = useMemo(() => tables.items.filter((i) => !i.archived), [tables.items]);
  const linkMeal = linkMealId ? tables.meals.find((m) => m.id === linkMealId) : undefined;
  const update = (key: string, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  // ---- Reading

  const read = (img: { data: string; mime: string }) => {
    setError('');
    setRetryable(false);
    lastImg.current = img;
    if (!cfg) {
      setPhase('error');
      setError(`Receipt reading needs a connected Google Sheet. ${AI_SETUP_HINT}`);
      return;
    }
    setPhase('reading');
    setJobId(
      startJob<ParsedReceipt>({
        label: 'Reading receipt',
        work: async () => (await api.parseReceipt(cfg, img.data, img.mime)).receipt,
        doneLabel: (r) => `Receipt ready: ${r.items?.length ?? 0} items${r.store ? ` from ${r.store}` : ''}`,
        // Only used when this screen was closed while the AI was reading.
        review: (r) => sheetsRef.current?.openReceipt({ parsed: r, linkMealId, from, scope: scopeIn }),
      }),
    );
  };

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    const url = URL.createObjectURL(f);
    urls.current.add(url);
    setPhotoUrl(url);
    setPhase('reading');
    try {
      // Receipts are long and narrow: a little more resolution keeps small print readable.
      read(await prepareImage(f, 1400, 0.75));
    } catch (e) {
      setPhase('error');
      setError((e as Error).message || 'Couldn’t open the photo.');
    }
  }

  // The screen is still open when the job finishes: show the result here.
  useEffect(() => {
    if (!job || !jobId) return;
    if (job.status === 'done') {
      apply(job.result as ParsedReceipt);
      dismissJob(jobId);
      setJobId(null);
    } else if (job.status === 'error') {
      setPhase('error');
      setError(friendlyAiError(job.error, 'Couldn’t read the receipt.'));
      setRetryable(isRetryableAiError(job.error) && !!lastImg.current);
      dismissJob(jobId);
      setJobId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);

  useEffect(() => {
    if (phase !== 'reading' || !job) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - job.startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [phase, job]);

  // Opened with a photo or a result. The timer keeps React's dev double-mount from reading twice.
  useEffect(() => {
    const t = window.setTimeout(() => {
      if (parsed) apply(parsed);
      else if (file) void onFile(file);
    }, 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function apply(r: ParsedReceipt) {
    const token = ++seq.current;
    setStore(r.store ?? '');
    if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) setDate(r.date);
    if (r.time && /^\d{1,2}:\d{2}$/.test(r.time)) {
      setTime(r.time.padStart(5, '0'));
      setTimeFromReceipt(true);
    }
    setPrinted(Number.isFinite(Number(r.total)) && Number(r.total) > 0 ? Number(r.total) : undefined);
    const foods = tables.foods.filter((f) => !f.memberId || f.memberId === memberId).map(toRef);
    let next: Row[] = buildDraftLines(r, items, foods).map((l) => ({
      ...l,
      learn: l.learn || l.how === 'barcode',
      lookup: l.kind !== 'meal' ? 'none' : l.kcal != null ? 'suggested' : cfg ? 'looking' : 'none',
      basis: l.kcal != null ? (l.qty > 1 ? `${l.qty} × ${l.servingLabel}` : l.servingLabel) : undefined,
    }));
    // A meal that's already logged: link it to the line that looks most like it.
    if (linkMeal) {
      const score = (x: Row) => similarity(x.name, { name: linkMeal.foodName, brand: undefined }) + (x.kind === 'meal' ? 0.5 : 0);
      const best = [...next].filter((x) => x.kind !== 'other').sort((a, b) => score(b) - score(a))[0];
      if (best) next = next.map((x) => (x.key === best.key ? { ...x, kind: 'meal', linkMealId: linkMeal.id, on: false, itemId: undefined, addNew: false } : x));
    }
    setRows(next);
    setPhase('review');
    for (const row of next) if (row.kind === 'meal' && row.lookup === 'looking') lookUp(row, token);
  }

  /** Missing nutrition for a meal line: the free AI estimate. */
  function lookUp(row: Row, token: number) {
    if (!cfg) return;
    const done = (patch: Partial<Row>) => {
      if (token !== seq.current) return;
      // Never overwrite numbers the person has started typing.
      setRows((rs) => rs.map((x) => (x.key === row.key && x.lookup === 'looking' ? { ...x, ...patch } : x)));
    };
    estimateFood(cfg, row.name)
      .then((f) => {
        if (!f) return done({ lookup: 'none' });
        const q = row.qty > 0 ? row.qty : 1;
        const r1 = (n: number) => Math.round(n * q * 10) / 10;
        done({
          lookup: 'suggested',
          kcal: Math.round(f.kcal * q),
          proteinG: r1(f.proteinG),
          carbsG: r1(f.carbsG),
          fatG: r1(f.fatG),
          servingLabel: f.serving,
          nutritionSource: 'ai',
          confidence: 'medium',
          note: f.note,
          basis: `${q === 1 ? f.serving : `${q} × ${f.serving}`} · AI estimate`,
        });
      })
      .catch(() => done({ lookup: 'none' }));
  }

  /** A photo of one dish: show it, read its nutrition and keep typed numbers. */
  async function onDishPhoto(key: string, f: File | null) {
    const row = rows.find((r) => r.key === key);
    if (!row) return;
    const s = (dishSeq.current[key] = (dishSeq.current[key] ?? 0) + 1);
    if (row.photoUrl) {
      URL.revokeObjectURL(row.photoUrl);
      urls.current.delete(row.photoUrl);
    }
    if (!f) return update(key, { photo: undefined, photoUrl: undefined, photoState: undefined });
    const url = URL.createObjectURL(f);
    urls.current.add(url);
    update(key, { photo: f, photoUrl: url, photoState: cfg ? 'reading' : 'failed' });
    if (!cfg) return;
    const stale = () => dishSeq.current[key] !== s;
    try {
      const img = await prepareImage(f, 1024, 0.7);
      const m = await scanDishPhoto(cfg, img.data, img.mime, row.name, row.qty > 0 ? row.qty : 1);
      if (stale()) return;
      if (!m) return update(key, { photoState: 'failed' });
      setRows((rs) =>
        rs.map((r) => {
          if (r.key !== key) return r;
          const typed = r.lookup === 'editing' ? (r.typed ?? []) : [];
          return {
            ...r,
            ...mergeTyped(r, m, typed),
            photoState: undefined,
            lookup: typed.length ? 'editing' : 'suggested',
            nutritionSource: typed.length ? 'manual' : 'ai',
            confidence: 'medium',
            servingLabel: r.qty > 1 ? `${r.qty} servings, from photo` : '1 serving, from photo',
            basis: 'From your photo · AI estimate',
          };
        }),
      );
    } catch {
      if (!stale()) update(key, { photoState: 'failed' });
    }
  }

  function moveTo(key: string, kind: ReceiptGroup) {
    const row = rows.find((r) => r.key === key);
    if (!row || row.kind === kind) return;
    const patch: Partial<Row> = { kind, linkMealId: kind === 'meal' ? row.linkMealId : undefined };
    if (kind === 'meal') {
      patch.on = true;
      if (row.kcal == null && row.lookup !== 'editing') patch.lookup = cfg ? 'looking' : 'none';
    }
    if (kind === 'grocery' && !row.itemId) patch.addNew = true;
    update(key, patch);
    if (patch.lookup === 'looking') lookUp({ ...row, ...patch } as Row, seq.current);
  }

  // ---- Totals

  const totalSen = linesSen(rows);
  const shown = useCountUp(totalSen, phase === 'review');
  const autoCat = defaultReceiptCategory(rows.map((r) => ({ kind: r.kind, totalSen: r.amountSen })));
  const pickedCat = category || autoCat;
  const scope: SpendScope = scopePick ?? (from === 'home' || pickedCat === 'Groceries' ? 'household' : 'personal');
  const printedSen = printed != null ? Math.round(printed * 100) : null;
  const gap = printedSen != null ? printedSen - totalSen : 0;
  const groceries = rows.filter((r) => r.kind === 'grocery');
  const meals = rows.filter((r) => r.kind === 'meal');
  const others = rows.filter((r) => r.kind === 'other');
  const linked = meals.find((r) => r.linkMealId);
  const mealCards = meals.filter((r) => !r.linkMealId);
  const restocks = groceries.filter((r) => r.itemId || r.addNew).length;
  const logs = mealCards.filter((r) => r.on).length;
  const sum = (rs: Row[]) => linesSen(rs);

  // ---- Save

  function save(force = false) {
    if (!rows.length || totalSen <= 0) return toast('Nothing to save yet');
    if (!memberId) return toast('Choose who you are in Settings first');
    if (!force) {
      const d = findDuplicateReceipt(tables, { store, date, totalSen, tz: TZ });
      if (d) return setDup(d);
    }
    const plan = planReceiptSave({
      lines: toReviewLines(rows),
      store,
      date,
      time,
      tz: TZ,
      memberId,
      scope,
      category: pickedCat,
      paymentMethod: payment,
      items: tables.items,
      shopping: tables.shopping,
    });
    const parts = [`Saved ${formatRM(plan.amountSen)}`];
    if (plan.restocked - plan.added > 0) parts.push(`${plan.restocked - plan.added} restocked`);
    if (plan.added) parts.push(`${plan.added} new item${plan.added === 1 ? '' : 's'}`);
    if (plan.meals) parts.push(`${plan.meals} meal${plan.meals === 1 ? '' : 's'} logged`);
    const alert = checkBudget({ add: { id: plan.expenseId, ts: Date.now(), amountSen: plan.amountSen, category: pickedCat, scope, memberId } });
    commitWithUndo(plan.ops, withAlert(parts.join(' · '), alert));

    // Dish photos go onto their meals, unless "keep meal photos" is off (then they only read the macros).
    const logged = mealCards.filter((r) => r.on && plan.mealIds[r.key]);
    if (keepPhotos)
      for (const r of logged.filter((x) => x.photo))
        void attachPhotoTo({ table: 'meals', field: 'photoUrl', id: plan.mealIds[r.key]!, name: r.name, file: r.photo!, maxSide: 800, quality: 0.7 }).catch((e: Error) =>
          toast(`Photo not saved: ${e.message}`),
        );
    const need = keepPhotos ? logged.filter((r) => !r.photo) : [];
    setOpen(false);
    if (need.length) setPhotoAsk({ ids: need.map((r) => plan.mealIds[r.key]!), name: need[0]!.name });
    else window.setTimeout(onClose, 320);
  }

  function attachMealPhoto(f: File) {
    const t = photoAsk;
    if (!t) return;
    void Promise.all(t.ids.map((id) => attachPhotoTo({ table: 'meals', field: 'photoUrl', id, name: t.name || 'Meal', file: f, maxSide: 800, quality: 0.7 })))
      .then(() => toast(t.ids.length > 1 ? 'Photo added to the meals' : 'Photo added to the meal'))
      .catch((e: Error) => toast(`Photo not saved: ${e.message}`));
  }

  // ---- UI

  const menuRow = rows.find((r) => r.key === menuFor);
  const pickRow = rows.find((r) => r.key === pickFor);
  const itemName = (id?: string) => tables.items.find((i) => i.id === id)?.name ?? '';
  const today = dayKey(Date.now(), TZ);
  const roundBtn = 'flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink-3 active:opacity-60';

  const priceInput = (r: Row) => (
    <div className="w-[92px] shrink-0">
      <NumberInput
        money
        value={r.amountSen / 100}
        onChange={(n) => update(r.key, { amountSen: Math.round((n ?? 0) * 100) })}
        aria-label={`Price of ${r.name} in RM`}
        className="bg-surface! px-2! text-right tabular-nums"
      />
    </div>
  );

  const header = (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pb-3 pt-2">
      <button type="button" onClick={onClose} className="h-11 justify-self-start px-1 text-[17px] text-ink-2">
        Cancel
      </button>
      <h3 className="text-[17px] font-semibold">Receipt</h3>
      <button
        type="button"
        onClick={() => save()}
        disabled={phase !== 'review' || totalSen <= 0}
        className="h-11 justify-self-end px-1 text-[17px] font-semibold text-accent disabled:opacity-35"
      >
        Save
      </button>
    </div>
  );

  return (
    <>
      <Sheet open={open} onClose={onClose} title="Receipt" tall header={header}>
        <style>{SCAN_CSS}</style>
        <input
          ref={takeRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />
        <input
          ref={chooseRef}
          type="file"
          accept="image/*"
          className="hidden"
          aria-hidden="true"
          tabIndex={-1}
          onChange={(e) => {
            void onFile(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        {phase === 'pick' && (
          <div className="rr-in pt-6 text-center">
            <p className="text-[17px] font-semibold">Scan a receipt</p>
            <p className="mx-auto mt-1 max-w-xs text-[15px] text-ink-3">One save adds the spend to Money, restocks your groceries and logs your meals.</p>
            <div className="mt-5 overflow-hidden rounded-2xl bg-muted text-left">
              <button type="button" onClick={() => takeRef.current?.click()} className="flex h-14 w-full items-center gap-3 px-4 text-[17px] text-accent active:opacity-60">
                <Camera size={20} aria-hidden="true" />
                Take photo
              </button>
              <div className="ml-12 h-px bg-line" />
              <button type="button" onClick={() => chooseRef.current?.click()} className="flex h-14 w-full items-center gap-3 px-4 text-[17px] text-accent active:opacity-60">
                <Images size={20} aria-hidden="true" />
                Choose photo
              </button>
            </div>
            {!cfg && <p className="mt-3 text-[13px] text-ink-3">Receipt reading needs a connected Google Sheet. {AI_SETUP_HINT}</p>}
          </div>
        )}

        {phase === 'reading' && (
          <div className="mt-2 overflow-hidden rounded-2xl bg-muted" role="status" aria-live="polite">
            <div className="relative h-72 w-full overflow-hidden bg-bg" style={{ ['--rr-h' as string]: '288px' }}>
              {photoUrl && <img src={photoUrl} alt="Receipt being read" className="h-full w-full object-contain" />}
              <div className="rr-shimmer pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-accent/15 to-transparent" aria-hidden="true" />
              <div className="rr-scanline pointer-events-none absolute inset-x-0 top-0 h-0.5 bg-accent" aria-hidden="true" />
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-black/55 py-2 text-[15px] font-medium text-white">
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                Reading receipt…{elapsed >= 3 ? ` ${elapsed} s` : ''}
              </div>
            </div>
            <p className="px-4 py-3 text-[13px] text-ink-3">You can close this. It keeps reading and shows Review when it’s done.</p>
          </div>
        )}

        {phase === 'error' && (
          <div className="rr-in mt-4 rounded-2xl bg-muted p-4">
            <p className="text-[15px] font-medium text-ink">Couldn’t read the receipt</p>
            <p className="mt-1 text-[15px] text-ink-3">{error}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {retryable && lastImg.current && (
                <button type="button" onClick={() => read(lastImg.current!)} className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-4 text-[15px] font-semibold text-accent-ink active:opacity-70">
                  <RotateCcw size={16} aria-hidden="true" />
                  Try again
                </button>
              )}
              <button type="button" onClick={() => takeRef.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-full bg-accent-soft px-4 text-[15px] font-semibold text-accent active:opacity-70">
                <Camera size={16} aria-hidden="true" />
                Take photo
              </button>
              <button type="button" onClick={() => chooseRef.current?.click()} className="inline-flex h-11 items-center gap-2 rounded-full bg-accent-soft px-4 text-[15px] font-semibold text-accent active:opacity-70">
                <Images size={16} aria-hidden="true" />
                Choose photo
              </button>
            </div>
          </div>
        )}

        {phase === 'review' && (
          <div className="min-w-0 pb-2">
            <div className="flex flex-col items-center pt-4">
              <p className="font-rounded text-[40px] font-semibold tabular-nums tracking-tight text-ink" aria-label={`Total ${formatRM(totalSen)}`}>
                <span className="mr-1.5 text-[26px] text-ink-3">RM</span>
                {(Math.round(shown) / 100).toFixed(2)}
              </p>
              <p className="text-[13px] text-ink-3">
                {rows.length} line{rows.length === 1 ? '' : 's'}
                {store ? ` · ${store}` : ''}
              </p>
            </div>

            {printedSen != null && gap !== 0 && (
              <div className="rr-in mt-3 flex items-start gap-3 rounded-2xl bg-warn-soft p-3" role="status">
                <AlertTriangle size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] text-ink">
                    The receipt says {formatRM(printedSen)}. The lines add up to {formatRM(totalSen)}.
                  </p>
                  <button
                    type="button"
                    onClick={() => setRows((rs) => [...rs, { ...otherLine(newId(), gap > 0 ? 'Tax and charges' : 'Discount', gap), lookup: 'none' }])}
                    className="mt-1 h-11 text-[15px] font-semibold text-accent active:opacity-60"
                  >
                    Add {formatRM(Math.abs(gap))} as Other
                  </button>
                </div>
              </div>
            )}

            {/* Details */}
            <div className="mt-4 overflow-hidden rounded-2xl bg-muted">
              <label className="flex min-h-[52px] items-center gap-3 px-4">
                <span className="w-24 shrink-0 text-[17px] text-ink-2">Shop</span>
                <input
                  value={store}
                  onChange={(e) => setStore(e.target.value)}
                  placeholder="Shop"
                  aria-label="Shop"
                  autoComplete="off"
                  list="receipt-stores"
                  className="h-11 min-w-0 flex-1 bg-transparent text-right text-base text-ink outline-none placeholder:text-ink-3"
                />
              </label>
              <div className="ml-4 h-px bg-line" />
              <div className="flex min-h-[52px] items-center gap-3 px-4">
                <span className="flex-1 text-[17px] text-ink-2">Date{timeFromReceipt ? ' & time' : ''}</span>
                <DateTimeInput
                  variant="pill"
                  mode="datetime"
                  value={`${date}T${time}`}
                  max={`${today}T23:59`}
                  onChange={(v) => {
                    const [d = today, t] = v.split('T');
                    setDate(d);
                    setTime(t || '12:00');
                  }}
                  aria-label="Date and time"
                />
              </div>
              <div className="ml-4 h-px bg-line" />
              <div className="flex min-h-[52px] items-center gap-3 px-4">
                <span className="w-24 shrink-0 text-[17px] text-ink-2">Paid with</span>
                <div className="min-w-0 flex-1">
                  <PaymentMethodInput value={payment} onChange={setPayment} />
                </div>
              </div>
              <div className="ml-4 h-px bg-line" />
              <label className="flex min-h-[52px] items-center gap-3 px-4">
                <span className="w-24 shrink-0 text-[17px] text-ink-2">Category</span>
                <div className="min-w-0 flex-1">
                  <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="Category">
                    <option value="">{autoCat} (suggested)</option>
                    {cats.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </div>
              </label>
              <div className="ml-4 h-px bg-line" />
              <div className="flex min-h-[52px] items-center gap-3 px-4">
                <span className="flex-1 text-[17px] text-ink-2">For</span>
                <div className="flex rounded-[9px] bg-bg p-0.5" role="radiogroup" aria-label="Who is it for?">
                  {(
                    [
                      ['personal', 'Just me'],
                      ['household', 'Household'],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={scope === v}
                      onClick={() => setScope(v)}
                      className={cx('h-8 rounded-[7px] px-3 text-[13px] font-medium', scope === v ? 'bg-surface text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]' : 'text-ink')}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <datalist id="receipt-stores">
              {stores.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>

            {/* Groceries */}
            {groceries.length > 0 && (
              <>
                <GroupHeader sen={sum(groceries)}>Groceries</GroupHeader>
                <div className="overflow-hidden rounded-2xl bg-muted">
                  {groceries.map((r, i) => (
                    <div key={r.key} className="rr-in" style={{ animationDelay: `${Math.min(i, 8) * 40}ms` }}>
                      {i > 0 && <div className="ml-4 h-px bg-line" />}
                      <div className="flex min-h-[56px] items-center gap-2 py-2 pl-4 pr-1">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[17px] text-ink">{r.name}</p>
                          <p className="truncate text-[13px] tabular-nums text-ink-3">
                            {[
                              r.qty > 1 ? `${r.qty} × ${formatRM(Math.round(r.amountSen / r.qty))}` : '',
                              r.itemId ? priceChangeNote(tables.purchases, r.itemId, r.amountSen / 100 / (r.qty > 0 ? r.qty : 1)) : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || (r.rawName && r.rawName !== r.name ? r.rawName : '')}
                          </p>
                        </div>
                        {priceInput(r)}
                        <button type="button" onClick={() => setMenuFor(r.key)} aria-label={`More for ${r.name}`} className={roundBtn}>
                          <MoreHorizontal size={18} />
                        </button>
                      </div>
                      {r.itemId && r.confirm ? (
                        <div className="mx-3 mb-3 rounded-xl bg-surface p-3">
                          <p className="text-[15px] text-ink">
                            Is {r.rawName || r.name} your {itemName(r.itemId)}?
                          </p>
                          <div className="mt-2 grid grid-cols-3 gap-2">
                            <button type="button" onClick={() => update(r.key, { confirm: false, learn: true })} className="h-11 rounded-full bg-accent text-[15px] font-semibold text-accent-ink active:opacity-70">
                              Yes
                            </button>
                            <button type="button" onClick={() => setPickFor(r.key)} className="h-11 rounded-full bg-accent-soft text-[15px] font-semibold text-accent active:opacity-70">
                              Pick another
                            </button>
                            <button
                              type="button"
                              onClick={() => update(r.key, { confirm: false, itemId: undefined, addNew: true, learn: false })}
                              className="h-11 rounded-full bg-accent-soft text-[15px] font-semibold text-accent active:opacity-70"
                            >
                              New item
                            </button>
                          </div>
                        </div>
                      ) : r.itemId ? (
                        <button type="button" onClick={() => setPickFor(r.key)} className="flex min-h-11 w-full items-center gap-2 pb-2 pl-4 pr-4 text-left active:opacity-60">
                          <Check size={15} className="shrink-0 text-ok" aria-hidden="true" />
                          <span className="min-w-0 flex-1 truncate text-[15px] text-ink-2">Restock {itemName(r.itemId)}</span>
                          <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
                        </button>
                      ) : (
                        <div className="flex min-h-11 items-center gap-2 pb-2 pl-4 pr-4">
                          <Badge tone="accent">New</Badge>
                          <button
                            type="button"
                            role="checkbox"
                            aria-checked={r.addNew}
                            onClick={() => update(r.key, { addNew: !r.addNew })}
                            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left active:opacity-60"
                          >
                            <span
                              className={cx(
                                'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-2',
                                r.addNew ? 'border-accent bg-accent text-accent-ink' : 'border-ink-3',
                              )}
                              aria-hidden="true"
                            >
                              {r.addNew && <Check size={14} strokeWidth={3} />}
                            </span>
                            <span className="truncate text-[15px] text-ink-2">Add to inventory</span>
                          </button>
                          <button type="button" onClick={() => setPickFor(r.key)} className="h-11 shrink-0 text-[15px] font-medium text-accent active:opacity-60">
                            Pick item
                          </button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </>
            )}

            {/* Meals */}
            {meals.length > 0 && (
              <>
                <GroupHeader sen={sum(meals)}>Meals</GroupHeader>
                {linked && (
                  <div className="rr-in mb-2 flex min-h-[56px] items-center gap-3 rounded-2xl bg-muted py-2 pl-4 pr-1">
                    <Link2 size={18} className="shrink-0 text-accent" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[17px] text-ink">{linked.name}</p>
                      <p className="truncate text-[13px] text-ink-3">Linked to {linkMeal?.foodName ?? 'your meal'} · {formatRM(linked.amountSen)}</p>
                    </div>
                    <button type="button" onClick={() => setLinkAsk(true)} className="h-11 shrink-0 px-3 text-[15px] font-medium text-accent active:opacity-60">
                      Change
                    </button>
                  </div>
                )}
                {mealCards.length > 0 && (
                  <>
                    <ReceiptMeals rows={mealCards} en={en} onChange={update} onPhoto={(k, f) => void onDishPhoto(k, f)} />
                    <div className="mt-2 flex flex-wrap gap-x-4 px-1">
                      {mealCards.map((r) => (
                        <button key={r.key} type="button" onClick={() => setMenuFor(r.key)} className="h-11 text-[13px] text-accent active:opacity-60">
                          Move {r.name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <p className="mt-1 px-1 text-[13px] text-ink-3">
                  {logs ? 'Logged in Food with their prices. Tap the numbers to check them, or add a photo of the dish.' : linked ? '' : 'Turn on Log as meal to add it to Food.'}
                </p>
              </>
            )}

            {/* Other */}
            {others.length > 0 && (
              <>
                <GroupHeader sen={sum(others)}>Other</GroupHeader>
                <div className="overflow-hidden rounded-2xl bg-muted">
                  {others.map((r, i) => (
                    <div key={r.key} className="rr-in">
                      {i > 0 && <div className="ml-4 h-px bg-line" />}
                      <div className="flex min-h-[52px] items-center gap-2 py-1 pl-4 pr-1">
                        <p className="min-w-0 flex-1 truncate text-[17px] text-ink">{r.name}</p>
                        {priceInput(r)}
                        <button type="button" onClick={() => setMenuFor(r.key)} aria-label={`More for ${r.name}`} className={roundBtn}>
                          <MoreHorizontal size={18} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-1.5 px-4 text-[13px] text-ink-3">Tax, bags, rounding and services stay on the spend.</p>
              </>
            )}

            <p className="mt-5 px-1 text-[13px] text-ink-3">
              Saves one {pickedCat} spend of {formatRM(totalSen)}
              {restocks ? `, restocks ${restocks} item${restocks === 1 ? '' : 's'}` : ''}
              {logs ? `, logs ${logs} meal${logs === 1 ? '' : 's'}` : ''}.
            </p>
            <button type="button" onClick={() => setPhase('pick')} className="mt-2 inline-flex h-11 items-center gap-2 px-1 text-[15px] font-medium text-accent active:opacity-60">
              <RotateCcw size={16} aria-hidden="true" />
              Scan again
            </button>
          </div>
        )}
      </Sheet>

      {menuRow && (
        <ActionSheet
          title={menuRow.name}
          onClose={() => setMenuFor(null)}
          actions={[
            ...(['grocery', 'meal', 'other'] as const).filter((k) => k !== menuRow.kind).map((k) => ({ label: `Move to ${GROUP_LABEL[k]}`, run: () => moveTo(menuRow.key, k) })),
            { label: 'Remove line', destructive: true, run: () => setRows((rs) => rs.filter((r) => r.key !== menuRow.key)) },
          ]}
        />
      )}

      {linkAsk && linked && (
        <ActionSheet
          title={`Which line is ${linkMeal?.foodName ?? 'your meal'}?`}
          onClose={() => setLinkAsk(false)}
          actions={[
            ...rows
              .filter((r) => r.key !== linked.key && r.kind !== 'other')
              .map((r) => ({
                label: r.name,
                run: () =>
                  setRows((rs) =>
                    rs.map((x) =>
                      x.key === r.key
                        ? { ...x, kind: 'meal' as const, linkMealId: linked.linkMealId, on: false, itemId: undefined, addNew: false }
                        : x.key === linked.key
                          ? { ...x, linkMealId: undefined, on: true }
                          : x,
                    ),
                  ),
              })),
            { label: 'Don’t link', destructive: true, run: () => update(linked.key, { linkMealId: undefined, on: true }) },
          ]}
        />
      )}

      {pickRow && (
        <ItemPicker
          title={pickRow.name}
          items={items}
          value={pickRow.itemId}
          onPick={(id) => {
            update(pickRow.key, id ? { itemId: id, confirm: false, learn: true, addNew: false } : { itemId: undefined, confirm: false, learn: false, addNew: true });
            setPickFor(null);
          }}
          onClose={() => setPickFor(null)}
        />
      )}

      {dup && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-8" role="alertdialog" aria-modal="true" aria-label="Already saved">
          <div className="animate-fade absolute inset-0 bg-black/40" onClick={() => setDup(null)} />
          <div className="relative w-full max-w-[270px] overflow-hidden rounded-[14px] bg-surface text-center">
            <div className="px-4 pb-4 pt-5">
              <p className="text-[17px] font-semibold">Already saved?</p>
              <p className="mt-1 text-[13px] text-ink-2">
                Looks like you already saved this receipt on {formatDate(dup.date)}
                {dup.store ? ` (${dup.store}, ${formatRM(dup.totalSen)})` : ` (${formatRM(dup.totalSen)})`}.
              </p>
            </div>
            <div className="grid grid-cols-2 border-t border-line">
              <button type="button" onClick={() => setDup(null)} className="h-11 border-r border-line text-[17px] font-semibold text-accent active:bg-muted">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setDup(null);
                  save(true);
                }}
                className="h-11 text-[17px] text-accent active:bg-muted"
              >
                Save anyway
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Skip leaves the meals without a photo; they're already saved. */}
      <PhotoSourceSheet
        open={!!photoAsk}
        title="Add a photo of your meal?"
        onPick={attachMealPhoto}
        onClose={() => {
          setPhotoAsk(null);
          window.setTimeout(onClose, 320);
        }}
      />
    </>
  );
}

/** Pick which inventory item a receipt line is (or a new item). */
function ItemPicker({
  title,
  items,
  value,
  onPick,
  onClose,
}: {
  title: string;
  items: { id: string; name: string; brand?: string }[];
  value?: string;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const ranked = [...items].map((i) => ({ i, s: q.trim() ? similarity(q, i) : 0 }));
    const out = q.trim() ? ranked.filter((x) => x.s > 0 || x.i.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => b.s - a.s) : ranked.sort((a, b) => a.i.name.localeCompare(b.i.name));
    return out.map((x) => x.i).slice(0, 80);
  }, [items, q]);
  return (
    <Sheet open onClose={onClose} title={`Which item is ${title}?`} tall>
      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search your items"
        aria-label="Search your items"
        autoComplete="off"
        className="h-11 w-full rounded-[10px] bg-muted px-3 text-base text-ink outline-none placeholder:text-ink-3"
      />
      <div className="mt-3 overflow-hidden rounded-2xl bg-muted">
        <button type="button" onClick={() => onPick(null)} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left text-[17px] text-accent active:opacity-60">
          New item
        </button>
        {list.map((i) => (
          <div key={i.id}>
            <div className="ml-4 h-px bg-line" />
            <button type="button" onClick={() => onPick(i.id)} className="flex min-h-[52px] w-full items-center gap-3 px-4 text-left active:opacity-60">
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[17px] text-ink">{i.name}</span>
                {i.brand && <span className="block truncate text-[13px] text-ink-3">{i.brand}</span>}
              </span>
              {i.id === value && <Check size={18} className="shrink-0 text-accent" aria-hidden="true" />}
            </button>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

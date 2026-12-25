// The one receipt screen. Every receipt scan (Money + tap / hold, Home scan, Food) opens this:
// photo -> read (it turns into dots) -> check: only the lines worth a look are on top, the rest waits folded in
// three groups, Groceries / Meals / Other -> one Save. Saving writes ONE spend for the whole receipt with its lines, restocks the groceries,
// logs the meals with their prices and ticks the shopping list, all in one commitWithUndo.
// Pure planning lives in src/lib/receiptSave.ts; matching / discounts / duplicates in src/lib/receipt.ts.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Camera, Check, ChevronDown, ChevronRight, Clock, Images, LayoutGrid, Link2, List, MoreHorizontal, RotateCcw } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { sheetsRef } from '@/app/sheets';
import { useKnownStores } from '@/components/BuySheet';
import { InventoryPickerTile } from '@/components/InventoryItemSelect';
import { LiveCamera } from '@/components/LiveCamera';
import { PaymentMethodInput } from '@/components/PaymentInput';
import { PhotoScanStage, useCountUp, useStaggerScanItems } from '@/components/ScanAnimation';
import { commitWithUndo, toast } from '@/components/toast';
import { Badge, Button, DateTimeInput, NumberInput, Select, Sheet, SwitchTrack, cx } from '@/components/ui';
import { AI_SETUP_HINT, friendlyAiError, isRetryableAiError } from '@/lib/api';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { formatDate } from '@/lib/dates';
import { estimateFood } from '@/lib/food/ai';
import { useEnergy } from '@/lib/food/energy';
import { mergeTyped } from '@/lib/food/fromReceipt';
import { formatRM } from '@/lib/food/money';
import { dayKey, toFormFields } from '@/lib/food/time';
import type { SpendScope } from '@/lib/food/types';
import type { Item } from '@/lib/types';
import { dismissJob, startJob, useJob } from '@/lib/jobs';
import { inboxDoneOps, sharedPhoto, type SentPhoto } from '@/lib/inbox';
import { newId } from '@/lib/ops';
import { attachPhotoTo, EMPTY_PHOTO, prepareImage } from '@/lib/photos';
import { keepReceiptPhoto, keepReceiptPref } from '@/lib/receiptPhotos';
import { priceChangeNote } from '@/lib/priceHistory';
import { checkLine } from '@/lib/receiptCheck';
import { receiptMemory } from '@/lib/receiptMemory';
import { readReceipt } from '@/lib/receiptScan';
import { play } from '@/lib/sfx';
import { warmAi } from '@/lib/warm';
import { findDuplicateReceipt, similarity, tidyStore, type DuplicateReceipt, type ParsedReceipt } from '@/lib/receipt';
import {
  buildDraftLines,
  defaultReceiptCategory,
  linesSen,
  otherLine,
  planReceiptSave,
  toReviewLines,
  SAME_AS_LAST,
  type DraftLine,
  type ReceiptGroup,
} from '@/lib/receiptSave';
import { PhotoSourceSheet } from '@/pages/food/PhotoSourceSheet';
import { toRef } from '@/pages/food/useFood';
import { scanDishPhoto } from '@/pages/money/dishPhoto';
import { CheckCard, ReceiptHead } from './ReceiptCheck';
import { ReceiptMeals, type ReceiptMealRow } from '@/pages/money/ReceiptMeals';
import { TZ, useBudgetCheck, withAlert } from '@/pages/money/shared';

export interface ReceiptOpenOpts {
  /** A photo to read straight away (e.g. Money's press and hold). Without it the screen asks for one. */
  file?: File;
  /** Sent with the iPhone Shortcut and waiting: without `file` its photo is fetched first; saving takes it off the list. */
  sent?: SentPhoto;
  /** Already read (job tray "Review"): `file` is then only shown. */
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

const GROUP_LABEL: Record<ReceiptGroup, string> = { grocery: 'Groceries', meal: 'Meals', other: 'Other' };

function GroupHeader({ children, sen }: { children: ReactNode; sen?: number }) {
  return (
    <div className="mb-1.5 mt-5 flex items-baseline justify-between px-4">
      <h3 className="text-[13px] font-medium text-ink-3">{children}</h3>
      {sen != null && <span className="text-[13px] text-ink-3">{formatRM(sen)}</span>}
    </div>
  );
}

/** An iOS action sheet (as on Money's scan button). */
function ActionSheet({ title, actions, onClose }: { title?: string; actions: { label: string; run: () => void; destructive?: boolean }[]; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title ?? 'Options'}>
      <div className="animate-fade absolute inset-0 bg-scrim" onClick={onClose} />
      <div className="animate-sheet pb-safe relative w-full max-w-lg px-2 pb-2">
        <div className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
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
        <button type="button" onClick={onClose} className="mt-2 h-14 w-full rounded-xl bg-surface text-[20px] font-semibold text-accent active:bg-muted">
          Cancel
        </button>
      </div>
    </div>
  );
}

export function ReceiptReview({ file, sent, parsed, linkMealId, from = 'home', scope: scopeIn, onClose }: ReceiptOpenOpts & { onClose: () => void }) {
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
  const [phase, setPhase] = useState<Phase>(parsed ? 'review' : file || sent ? 'reading' : 'pick');
  /** The lines did not add up, so the photo is being read a second time. */
  const [again, setAgain] = useState(false);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [retryable, setRetryable] = useState(false);
  /** The photo that was sent is still being fetched, or could not be. */
  const [fetching, setFetching] = useState(!!sent && !file && !parsed);
  const lastImg = useRef<{ data: string; mime: string } | null>(null);
  const lastFile = useRef<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  /** Keep the photo with the receipt. Not offered when there is no photo to keep. */
  const [keep, setKeep] = useState(keepReceiptPref.get);
  const [parking, setParking] = useState(false);
  const job = useJob(jobId);
  const takeRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLInputElement>(null);

  const [rows, setRows] = useState<Row[]>([]);
  const [store, setStore] = useState('');
  /** The shop as printed: remembered when the person calls it something else. */
  const [storeRead, setStoreRead] = useState('');
  /** The line that stays lit in the photo. */
  const [active, setActive] = useState<string | null>(null);
  const [details, setDetails] = useState(false);
  const [rest, setRest] = useState(false);
  const [lit, setLit] = useState(false);
  const [date, setDate] = useState(() => dayKey(sent?.at ?? Date.now(), TZ));
  const [time, setTime] = useState(() => toFormFields(sent?.at ?? Date.now(), TZ).time || '12:00');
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
  /** A photo from the "To check" list is already in Drive. */
  const sentFile = sent ? (tables.inbox ?? []).find((p) => p.id === sent.inboxId)?.fileId : undefined;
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
    setAgain(false);
    const shot = lastFile.current;
    setJobId(
      startJob<ParsedReceipt>({
        label: 'Reading receipt',
        work: () => readReceipt(cfg, img, items, () => setAgain(true)),
        doneLabel: (r) => `Receipt ready: ${r.items?.length ?? 0} items${r.store ? ` from ${r.store}` : ''}`,
        // Only used when this screen was closed while the AI was reading.
        review: (r) => sheetsRef.current?.openReceipt({ parsed: r, file: shot ?? undefined, sent, linkMealId, from, scope: scopeIn }),
      }),
    );
  };

  function showPhoto(f: File) {
    lastFile.current = f;
    const url = URL.createObjectURL(f);
    urls.current.add(url);
    setPhotoUrl(url);
  }

  async function onFile(f: File | undefined) {
    if (!f) return;
    if (photoUrl) URL.revokeObjectURL(photoUrl);
    showPhoto(f);
    setFetching(false);
    setPhase('reading');
    try {
      // Receipts are long and narrow: a little more resolution keeps small print readable.
      const img = await prepareImage(f, 1400, 0.75);
      if (img.empty) throw new Error(EMPTY_PHOTO);
      read(img);
    } catch (e) {
      setPhase('error');
      setError((e as Error).message || 'Couldn’t open the photo.');
    }
  }

  const isOpen = useRef(false);
  /** The photo from the iPhone Shortcut: fetch it, then read it like any other. */
  async function openSent() {
    if (!sent) return;
    setError('');
    setPhase('reading');
    setFetching(true);
    try {
      if (!cfg) throw new Error('Connect Rumah to your Google Sheet first. The photo is kept there.');
      const f = await sharedPhoto(cfg, sent.inboxId);
      if (!isOpen.current) return; // closed before the photo came: it stays on the list
      await onFile(f);
    } catch (e) {
      setPhase('error');
      setError(friendlyAiError((e as Error).message, 'Couldn’t open the photo.'));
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

  // Opened with a photo or a result. The timer keeps React's dev double-mount from reading twice.
  useEffect(() => {
    isOpen.current = true;
    const t = window.setTimeout(() => {
      if (parsed) {
        if (file) showPhoto(file);
        apply(parsed);
      } else if (file) void onFile(file);
      else if (sent) void openSent();
    }, 0);
    return () => {
      isOpen.current = false;
      window.clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function apply(r: ParsedReceipt) {
    const token = ++seq.current;
    // What was done with this shop and these lines before is done again.
    const memory = receiptMemory(tables, memberId);
    const shop = memory.store(r.store);
    setStore(shop?.name ?? tidyStore(r.store, stores));
    setStoreRead(r.store ?? '');
    if (shop?.paymentMethod) setPayment((p) => p || shop.paymentMethod!);
    if (shop?.category) setCategory((c) => c || shop.category!);
    if (shop) setScope((x) => x ?? shop.scope);
    setActive(null);
    setLit(false);
    setDetails(!shop && !r.store);
    if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) setDate(r.date);
    if (r.time && /^\d{1,2}:\d{2}$/.test(r.time)) {
      setTime(r.time.padStart(5, '0'));
      setTimeFromReceipt(true);
    }
    setPrinted(Number.isFinite(Number(r.total)) && Number(r.total) > 0 ? Number(r.total) : undefined);
    const foods = tables.foods.filter((f) => !f.memberId || f.memberId === memberId).map(toRef);
    let next: Row[] = buildDraftLines(r, items, foods, undefined, memory).map((l) => ({
      ...l,
      learn: l.learn || l.how === 'barcode',
      lookup: l.kind !== 'meal' ? 'none' : l.kcal != null ? 'suggested' : cfg ? 'looking' : 'none',
      basis: l.note === SAME_AS_LAST ? 'Like last time' : l.kcal != null ? (l.qty > 1 ? `${l.qty} × ${l.servingLabel}` : l.servingLabel) : undefined,
    }));
    // A meal that's already logged: link it to the line that looks most like it.
    if (linkMeal) {
      const score = (x: Row) => similarity(x.name, { name: linkMeal.foodName, brand: undefined }) + (x.kind === 'meal' ? 0.5 : 0);
      const best = [...next].filter((x) => x.kind !== 'other').sort((a, b) => score(b) - score(a))[0];
      if (best) next = next.map((x) => (x.key === best.key ? { ...x, kind: 'meal', linkMealId: linkMeal.id, on: false, itemId: undefined, addNew: false } : x));
    }
    setRows(next);
    // A short receipt has nothing worth folding away.
    setRest(next.length < 5);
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
          basis: `${q === 1 ? f.serving : `${q} × ${f.serving}`}, AI estimate`,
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
            basis: 'From your photo, AI estimate',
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
    patch.checked = true;
    update(key, patch);
    if (patch.lookup === 'looking') lookUp({ ...row, ...patch } as Row, seq.current);
  }

  // ---- Totals

  const totalSen = linesSen(rows);
  // The total counts up once the lines in the photo are lit (or straight away without a photo).
  const shown = useCountUp(totalSen, phase === 'review' && (lit || !photoUrl));
  useEffect(() => {
    if (phase !== 'review' || lit) return;
    const id = window.setTimeout(() => setLit(true), 3500);
    return () => window.clearTimeout(id);
  }, [phase, lit]);
  useEffect(() => {
    if (phase === 'pick') warmAi();
  }, [phase]);
  const reviewRef = useRef<HTMLDivElement>(null);
  useStaggerScanItems(reviewRef, phase === 'review');
  const autoCat = defaultReceiptCategory(rows.map((r) => ({ kind: r.kind, totalSen: r.amountSen })));
  const pickedCat = category || autoCat;
  const scope: SpendScope = scopePick ?? (from === 'home' || pickedCat === 'Groceries' ? 'household' : 'personal');
  const printedSen = printed != null ? Math.round(printed * 100) : null;
  const gap = printedSen != null ? printedSen - totalSen : 0;
  const toCheck = rows.flatMap((row) => {
    const reason = checkLine(row, tables.purchases);
    return reason ? [{ row, reason }] : [];
  });
  const fine = rows.filter((r) => !toCheck.some((c) => c.row.key === r.key));
  const groceries = fine.filter((r) => r.kind === 'grocery');
  const meals = fine.filter((r) => r.kind === 'meal');
  const others = fine.filter((r) => r.kind === 'other');
  const linked = rows.find((r) => r.linkMealId);
  const mealCards = meals.filter((r) => !r.linkMealId);
  const restocks = rows.filter((r) => r.kind === 'grocery' && (r.itemId || r.addNew)).length;
  const logs = rows.filter((r) => r.kind === 'meal' && !r.linkMealId && r.on).length;
  const fresh = groceries.filter((r) => !r.itemId && r.addNew).length;
  const noKcal = mealCards.filter((r) => r.on && r.lookup === 'none').length;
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
      storeRead,
      date,
      time,
      tz: TZ,
      memberId,
      fileId: keep ? sentFile : undefined,
      scope,
      category: pickedCat,
      paymentMethod: payment,
      items: tables.items,
      shopping: tables.shopping,
      purchases: tables.purchases,
    });
    const parts = [`Saved ${formatRM(plan.amountSen)}`];
    if (plan.restocked - plan.added > 0) parts.push(`${plan.restocked - plan.added} restocked`);
    if (plan.already) parts.push(`${plan.already} already in stock`);
    if (plan.added) parts.push(`${plan.added} new item${plan.added === 1 ? '' : 's'}`);
    if (plan.meals) parts.push(`${plan.meals} meal${plan.meals === 1 ? '' : 's'} logged`);
    const alert = checkBudget({ add: { id: plan.expenseId, ts: Date.now(), amountSen: plan.amountSen, category: pickedCat, scope, memberId } });
    commitWithUndo([...plan.ops, ...inboxDoneOps(tables, sent?.inboxId)], withAlert(parts.join(', '), alert));

    const shot = lastFile.current;
    if (keep && shot && !sentFile && cfg)
      void keepReceiptPhoto(shot, { id: plan.receiptId, name: ['Receipt', store, date].filter(Boolean).join(' ') }, toast).catch((e: Error) => toast(`Photo not kept: ${e.message}`));

    // Dish photos go onto their meals, unless "keep meal photos" is off (then they only read the macros).
    const logged = rows.filter((r) => r.kind === 'meal' && !r.linkMealId && r.on && plan.mealIds[r.key]);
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

  /** The photo now, the lines another time: it waits on Money's "To check" list like one sent with the Shortcut. */
  async function checkLater() {
    const shot = lastFile.current;
    if (!shot || !memberId || parking) return;
    setParking(true);
    try {
      await keepReceiptPhoto(shot, { id: newId(), name: 'Receipt', later: { memberId, ts: Date.now() } }, toast);
      if (jobId) dismissJob(jobId);
      toast('Photo kept. Find it in Money, under To check');
      setOpen(false);
      window.setTimeout(onClose, 320);
    } catch (e) {
      setParking(false);
      toast(`Photo not kept: ${(e as Error).message}`);
    }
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
        className="bg-surface! px-2! text-right"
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
      <Sheet
        open={open}
        onClose={onClose}
        title="Receipt"
        tall
        header={header}
        footer={
          phase === 'review' ? (
            <Button variant="primary" size="lg" className="w-full" disabled={totalSen <= 0} onClick={() => save()}>
              Save receipt, {formatRM(totalSen)}
            </Button>
          ) : undefined
        }
      >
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
          <div className="drawer-in pt-2">
            <LiveCamera
              target="receipt"
              onCapture={(f) => void onFile(f)}
              onGallery={() => chooseRef.current?.click()}
              onNativeCamera={() => takeRef.current?.click()}
              hint="One save adds the spend to Money, restocks your groceries and logs your meals."
            />
            {!cfg && <p className="mt-3 text-center text-[13px] text-ink-3">Receipt reading needs a connected Google Sheet. {AI_SETUP_HINT}</p>}
          </div>
        )}

        {phase === 'reading' && (
          <div className="mx-auto mt-2 max-w-[320px]">
            <PhotoScanStage photoUrl={photoUrl} alt="Your receipt in dots" label={fetching ? 'Fetching your photo' : again ? 'The lines don’t add up yet. Reading it again' : 'Reading the receipt'} maxHeight={420} />
            {!fetching && <p className="px-4 pt-3 text-center text-[13px] text-ink-3">You can close this. It keeps reading and shows Review when it’s done.</p>}
            {!fetching && !sent && photoUrl && (
              <div className="py-1 text-center">
                <button type="button" onClick={() => void checkLater()} disabled={parking} className="h-11 px-4 text-[15px] font-semibold text-accent active:opacity-60">
                  Keep the photo, check it later
                </button>
              </div>
            )}
          </div>
        )}

        {phase === 'error' && (
          <div className="drawer-in mt-4 rounded-2xl bg-muted p-4">
            <p className="text-[15px] font-medium text-ink">{fetching ? 'Couldn’t fetch the photo' : 'Couldn’t read the receipt'}</p>
            <p className="mt-1 text-[15px] text-ink-3">{error}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {(fetching || (retryable && lastImg.current)) && (
                <button type="button" onClick={() => (fetching ? void openSent() : read(lastImg.current!))} className="inline-flex h-11 items-center gap-2 rounded-full bg-accent px-4 text-[15px] font-semibold text-accent-ink active:opacity-70">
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
              {cfg && !sent && photoUrl && (
                <button type="button" onClick={() => void checkLater()} disabled={parking} className="inline-flex h-11 items-center gap-2 rounded-full bg-accent-soft px-4 text-[15px] font-semibold text-accent active:opacity-70">
                  <Clock size={16} aria-hidden="true" />
                  Check it later
                </button>
              )}
            </div>
          </div>
        )}

        {phase === 'review' && (
          <div ref={reviewRef} className="min-w-0 pb-2">
            <ReceiptHead
              photoUrl={photoUrl}
              spots={rows.map((r) => r.spot ?? null)}
              active={active && rows.some((r) => r.key === active && r.spot) ? rows.findIndex((r) => r.key === active) : null}
              onSpot={(i) => setActive((k) => (k === rows[i]?.key ? null : (rows[i]?.key ?? null)))}
              onLit={() => {
                setLit(true);
                play('done');
              }}
              shownSen={Math.round(shown)}
              totalSen={totalSen}
              printedSen={printedSen}
              where={[store, formatDate(date)].filter(Boolean).join(', ')}
              onAddGap={() => setRows((rs) => [...rs, { ...otherLine(newId(), gap > 0 ? 'Tax and charges' : 'Discount', gap), lookup: 'none' }])}
            />
            {/* The line tapped in the photo, by name. */}
            <p aria-live="polite" className={cx('truncate pt-2 text-[15px] text-ink', !active && 'sr-only')}>
              {active ? [rows.find((r) => r.key === active)?.name, formatRM(rows.find((r) => r.key === active)?.amountSen ?? 0)].filter(Boolean).join(', ') : ''}
            </p>

            {/* Details: one line until they need a change. */}
            <div className="mt-4 overflow-hidden rounded-2xl bg-muted" data-scan-item>
              <button type="button" aria-expanded={details} onClick={() => setDetails((v) => !v)} className="flex min-h-13 w-full items-center gap-3 px-4 text-left active:opacity-60">
                <span className="min-w-0 flex-1 truncate text-[15px] text-ink-2">
                  {[pickedCat, scope === 'household' ? 'for the household' : 'just me', payment ? `paid with ${payment}` : ''].filter(Boolean).join(', ')}
                </span>
                <ChevronDown size={18} className={cx('shrink-0 text-ink-3 transition-transform duration-200', details && 'rotate-180')} aria-hidden="true" />
              </button>
              {details && (
                <div className="drawer-in border-t border-line">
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
                          className={cx('h-8 rounded-[9px] px-3 text-[13px] font-medium', scope === v ? 'bg-thumb text-ink shadow-[0_1px_3px_var(--shade)]' : 'text-ink')}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
            {cfg && (photoUrl || sentFile) && (
              <button
                type="button"
                role="switch"
                aria-checked={keep}
                onClick={() => {
                  setKeep(!keep);
                  keepReceiptPref.set(!keep);
                }}
                className="mt-2 flex min-h-13 w-full items-center gap-3 rounded-2xl bg-muted px-4 text-left active:opacity-60"
                data-scan-item
              >
                <span className="min-w-0 flex-1 truncate text-[17px] text-ink">Keep the receipt photo</span>
                <SwitchTrack on={keep} />
              </button>
            )}
            <datalist id="receipt-stores">
              {stores.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>

            {toCheck.length > 0 && (
              <section aria-label="Lines to check" className="mt-5" data-scan-item>
                <h3 className="mb-2 text-[17px] font-semibold text-ink">{toCheck.length === 1 ? 'Check this line' : `Check these ${toCheck.length} lines`}</h3>
                <ul className="space-y-2">
                  {toCheck.map(({ row, reason }) => (
                    <CheckCard
                      key={row.key}
                      line={row}
                      reason={reason}
                      itemName={itemName(row.itemId)}
                      photoUrl={photoUrl}
                      onPatch={(p) => update(row.key, p)}
                      onPick={() => setPickFor(row.key)}
                      onMore={() => setMenuFor(row.key)}
                    />
                  ))}
                </ul>
              </section>
            )}

            {fine.length > 0 && (
              <button
                type="button"
                aria-expanded={rest}
                onClick={() => setRest((v) => !v)}
                className="mt-5 flex min-h-14 w-full items-center gap-3 rounded-2xl bg-muted px-4 text-left active:opacity-60"
                data-scan-item
              >
                <Check size={18} strokeWidth={2.5} className="shrink-0 text-ok" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[17px] text-ink">
                    {fine.length} line{fine.length === 1 ? '' : 's'} look{fine.length === 1 ? 's' : ''} right
                  </span>
                  {(fresh > 0 || noKcal > 0) && (
                    <span className="block truncate text-[13px] text-ink-3">
                      {[fresh > 0 && `${fresh} new in your stock`, noKcal > 0 && `${noKcal} without calories`].filter(Boolean).join(', ')}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-[15px] text-ink-2">{formatRM(sum(fine))}</span>
                <ChevronDown size={18} className={cx('shrink-0 text-ink-3 transition-transform duration-200', rest && 'rotate-180')} aria-hidden="true" />
              </button>
            )}

            {rest && (
              <div className="drawer-in">
                {/* Groceries */}
                {groceries.length > 0 && (
                  <>
                    <GroupHeader sen={sum(groceries)}>Groceries</GroupHeader>
                    <div className="overflow-hidden rounded-2xl bg-muted">
                      {groceries.map((r, i) => (
                        <div key={r.key} data-scan-item>
                          {i > 0 && <div className="ml-4 h-px bg-line" />}
                          <div className="flex min-h-[56px] items-center gap-2 py-2 pl-4 pr-1">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-[17px] text-ink">{r.name}</p>
                              <p className="truncate text-[13px] text-ink-3">
                                {[
                                  r.qty > 1 ? `${r.qty} × ${formatRM(Math.round(r.amountSen / r.qty))}` : '',
                                  r.itemId ? priceChangeNote(tables.purchases, r.itemId, r.amountSen / 100 / (r.qty > 0 ? r.qty : 1)) : '',
                                ]
                                  .filter(Boolean)
                                  .join(', ') || (r.rawName && r.rawName !== r.name ? r.rawName : '')}
                              </p>
                            </div>
                            {priceInput(r)}
                            <button type="button" onClick={() => setMenuFor(r.key)} aria-label={`More for ${r.name}`} className={roundBtn}>
                              <MoreHorizontal size={18} />
                            </button>
                          </div>
                          {r.itemId ? (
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
                    {linked && fine.includes(linked) && (
                      <div className="mb-2 flex min-h-[56px] items-center gap-3 rounded-2xl bg-muted py-2 pl-4 pr-1">
                        <Link2 size={18} className="shrink-0 text-accent" aria-hidden="true" />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[17px] text-ink">{linked.name}</p>
                          <p className="truncate text-[13px] text-ink-3">Linked to {linkMeal?.foodName ?? 'your meal'}, {formatRM(linked.amountSen)}</p>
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
                        <div key={r.key} data-scan-item>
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
              </div>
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
            update(pickRow.key, id ? { itemId: id, confirm: false, checked: true, learn: true, addNew: false } : { itemId: undefined, confirm: false, checked: true, learn: false, addNew: true });
            setPickFor(null);
          }}
          onClose={() => setPickFor(null)}
        />
      )}

      {dup && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-8" role="alertdialog" aria-modal="true" aria-label="Already saved">
          <div className="animate-fade absolute inset-0 bg-scrim" onClick={() => setDup(null)} />
          <div className="relative w-full max-w-[270px] overflow-hidden rounded-xl bg-surface text-center">
            <div className="px-4 pb-4 pt-5">
              <p className="text-[17px] font-semibold">Already saved?</p>
              <p className="mt-1 text-[13px] text-ink-2">
                Looks like you already saved this receipt on {formatDate(dup.date)}
                {dup.store ? ` (${dup.store}, ${formatRM(dup.totalSen)})` : ` (${formatRM(dup.totalSen)})`}.
              </p>
            </div>
            <div className="grid grid-cols-2 border-t border-line">
              <button
                type="button"
                onClick={() => {
                  setDup(null);
                  if (!sent) return;
                  commitWithUndo(inboxDoneOps(tables, sent.inboxId), 'Taken off the list');
                  onClose();
                }}
                className="h-11 border-r border-line text-[17px] font-semibold text-accent active:bg-muted"
              >
                {sent ? 'Take off list' : 'Cancel'}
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
  items: Item[];
  value?: string;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'details'>('grid');
  const list = useMemo(() => {
    const ranked = [...items].map((i) => ({ i, s: q.trim() ? similarity(q, i) : 0 }));
    const out = q.trim() ? ranked.filter((x) => x.s > 0 || x.i.name.toLowerCase().includes(q.trim().toLowerCase())).sort((a, b) => b.s - a.s) : ranked.sort((a, b) => a.i.name.localeCompare(b.i.name));
    return out.map((x) => x.i).slice(0, 80);
  }, [items, q]);
  return (
    <Sheet open onClose={onClose} title={`Which item is ${title}?`} tall>
      <div className="flex items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search your items"
          aria-label="Search your items"
          autoComplete="off"
          className="h-11 min-w-0 flex-1 rounded-xl bg-muted px-3 text-base text-ink outline-none placeholder:text-ink-3"
        />
        <button
          type="button"
          aria-label={viewMode === 'grid' ? 'Switch to details view' : 'Switch to 3x grid view'}
          onClick={() => setViewMode((m) => (m === 'grid' ? 'details' : 'grid'))}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-muted text-ink-2 active:opacity-60"
        >
          {viewMode === 'grid' ? <List size={18} strokeWidth={1.75} /> : <LayoutGrid size={18} strokeWidth={1.75} />}
        </button>
      </div>
      <div className="mt-3">
        <button
          type="button"
          onClick={() => onPick(null)}
          className="mb-3 flex h-11 w-full items-center justify-center rounded-xl bg-accent-soft px-4 text-[15px] font-semibold text-accent active:opacity-60"
        >
          + Add as new item
        </button>
        {viewMode === 'grid' ? (
          <div className="grid grid-cols-3 gap-2">
            {list.map((i) => (
              <InventoryPickerTile key={i.id} item={i} active={i.id === value} onPick={() => onPick(i.id)} />
            ))}
          </div>
        ) : (
          <div className="overflow-hidden rounded-2xl bg-muted">
            {list.map((i, idx) => (
              <div key={i.id}>
                {idx > 0 && <div className="ml-4 h-px bg-line" />}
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
        )}
      </div>
    </Sheet>
  );
}

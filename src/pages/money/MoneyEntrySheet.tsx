// One sheet to add or edit an expense, an income or a repeat bill: big RM amount with a calculator
// (and a receipt scan for expenses), category picker, payment / account chips and a details card.
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BellRing,
  Calculator,
  CalendarClock,
  CalendarDays,
  Check,
  ChevronRight,
  Delete,
  Loader2,
  LocateFixed,
  MapPin,
  NotebookPen,
  PenLine,
  Plus,
  ReceiptText,
  Repeat,
  RotateCcw,
  Store,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '@/app/state';
import { useKnownStores } from '@/components/BuySheet';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, DateTimeInput, Sheet, buttonClass, cx } from '@/components/ui';
import { AI_SETUP_HINT, api, friendlyAiError } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { formatRM, senToInput } from '@/lib/food/money';
import { settlePriceText } from '@/lib/price';
import { deleteExpenseOps } from '@/lib/food/ops';
import { dayKey, fromFormFields, toFormFields } from '@/lib/food/time';
import { type Expense, type SpendScope } from '@/lib/food/types';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { BILL_FREQUENCIES, INCOME_SOURCES, addDaysIso, type Bill, type BillFrequency, type Income } from '@/lib/money';
import { prepareImage } from '@/lib/photos';
import {
  accountOptions,
  amountText,
  catOptions,
  cleanAmount,
  evalExpression,
  isSum,
  pressKey,
  removeName,
  renameName,
  saveName,
  shortPlaceName,
  type EntryKind,
} from '@/lib/moneyForm';
import { newId } from '@/lib/ops';
import { CategoryPicker } from './CategoryPicker';
import { entryCatStyle } from './catIcons';
import { AccountChips, PAY_ICONS, PaymentChips, paymentList } from './EntryChips';
import { ArrangeSheet } from '@/components/Arrange';
import { useListOrder } from '@/lib/order';
import { amountFontPx, buildBillRow, countUp, receiptToFill, type ReceiptFill } from './entryHelpers';
import { markBillPaidOps } from './model';
import { useMoneyPrefs, usePaymentExtras, useUsedAccounts } from './prefs';
import { TZ, useBudgetCheck, withAlert } from './shared';
import { ReceiptMeals, type ReceiptMealRow } from './ReceiptMeals';
import { estimateFood } from '@/lib/food/ai';
import { useEnergy } from '@/lib/food/energy';
import { mergeTyped, namesNote, planReceiptMeals, receiptMealLines } from '@/lib/food/fromReceipt';
import { attachPhotoTo } from '@/lib/photos';
import { scanDishPhoto } from './dishPhoto';
import type { ParsedReceipt } from '@/lib/receipt';
import { toRef } from '@/pages/food/useFood';

type Mode = EntryKind | 'bill';
type FillKey = 'amount' | 'merchant' | 'date' | 'category' | 'note';
interface ScanState {
  url: string;
  status: 'reading' | 'done' | 'error';
}

/** Scan + fill animations. Plain CSS so they can switch off for reduced motion. */
const SCAN_CSS = `
@keyframes money-fill { 0%, 35% { box-shadow: inset 0 0 0 2px var(--accent), inset 0 0 0 999px color-mix(in srgb, var(--accent) 16%, transparent); } 100% { box-shadow: inset 0 0 0 2px transparent, inset 0 0 0 999px transparent; } }
.money-fill { animation: money-fill 1.1s ease-out; }
@keyframes money-scanline { from { top: 0; } to { top: calc(100% - 3px); } }
.money-scanline { animation: money-scanline 1.5s ease-in-out infinite alternate; }
@keyframes money-shimmer { from { transform: translateY(-100%); } to { transform: translateY(100%); } }
.money-shimmer { animation: money-shimmer 1.5s ease-in-out infinite alternate; }
@media (prefers-reduced-motion: reduce) { .money-fill, .money-scanline, .money-shimmer { animation: none !important; } .money-shimmer { display: none; } }
`;

const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const KEYS = ['C', '⌫', '÷', '×', '7', '8', '9', '−', '4', '5', '6', '+', '1', '2', '3', '=', '0', '.'];

function SectionLabel({ children }: { children: string }) {
  return <p className="mb-2 mt-5 text-[13px] font-medium text-ink-3">{children}</p>;
}

/** The amount text as a number (works out a sum like "12.50+3"). */
function amountValue(text: string): number {
  const v = evalExpression(text);
  return v != null && v > 0 ? v : 0;
}

export function MoneyEntrySheet({
  expense,
  income,
  bill,
  memberId,
  onClose,
  scanFile,
  onMealsSaved,
}: {
  expense?: Partial<Expense>;
  income?: Partial<Income>;
  /** A bill to add (`{ scope }`) or edit. */
  bill?: Partial<Bill>;
  memberId: string;
  onClose: () => void;
  /** A receipt photo to read as soon as the sheet opens (round + button, press and hold). */
  scanFile?: File;
  /** Meals were logged from receipt lines with this save (offer a meal photo). */
  onMealsSaved?: (mealIds: string[], name: string) => void;
}) {
  const { tables, config } = useApp();
  const checkBudget = useBudgetCheck();
  const [prefs, savePrefs] = useMoneyPrefs(memberId);
  const usedAccounts = useUsedAccounts();
  const stores = useKnownStores();
  const orderedCats = useExpenseCategories().list;
  const editId = expense?.id ?? income?.id ?? bill?.id;
  const isNew = !editId;
  const init: { amountSen?: number; ts?: number; paymentMethod?: string; account?: string; location?: string; scope?: SpendScope; memberId?: string } =
    expense ?? income ?? bill ?? {};
  const start = toFormFields(init.ts ?? Date.now(), TZ);
  const today = dayKey(Date.now(), TZ);

  const [kind, setKind] = useState<Mode>(bill ? 'bill' : income ? 'income' : 'expense');
  const [amount, setAmount] = useState(init.amountSen ? senToInput(init.amountSen) : '');
  const [calc, setCalc] = useState(false);
  const [expenseCat, setExpenseCat] = useState(expense?.category || 'Food & Drinks');
  const [incomeCat, setIncomeCat] = useState(income?.source || 'Salary');
  const [billCat, setBillCat] = useState(bill?.category || 'Bills & Utilities');
  const [payment, setPayment] = useState(init.paymentMethod ?? (isNew ? prefs.defaultPayment ?? '' : ''));
  const [account, setAccount] = useState(init.account ?? (isNew ? prefs.defaultAccount ?? '' : ''));
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time || '12:00');
  const [note, setNote] = useState(() => {
    if (income) return income.notes ?? '';
    if (bill) return bill.notes ?? '';
    const item = expense?.item ?? '';
    return item && item !== expense?.category ? item : '';
  });
  const [location, setLocation] = useState(init.location ?? '');
  const [merchant, setMerchant] = useState(expense?.merchant ?? bill?.merchant ?? '');
  const [scope, setScope] = useState<SpendScope>(init.scope ?? (bill ? 'household' : 'personal'));
  // Bill-only fields.
  const [billName, setBillName] = useState(bill?.name ?? '');
  const [frequency, setFrequency] = useState<BillFrequency>(bill?.frequency ?? 'monthly');
  const [nextDue, setNextDue] = useState(bill?.nextDue || today);
  const [remind, setRemind] = useState(bill?.active !== false);

  const [picker, setPicker] = useState(false);
  const [locating, setLocating] = useState(false);
  const [asking, setAsking] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [sortPay, setSortPay] = useState(false);
  const payOrder = useListOrder('payments');
  const amountRef = useRef<HTMLInputElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  // Receipt scan.
  const [scanAsk, setScanAsk] = useState(false);
  const [scan, setScan] = useState<ScanState | null>(null);
  const [flash, setFlash] = useState<ReadonlySet<FillKey>>(new Set());
  const takeRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLInputElement>(null);
  const scanToken = useRef(0);
  const timers = useRef<number[]>([]);
  const raf = useRef<number | undefined>(undefined);
  const urlRef = useRef<string | null>(null);
  // Receipt lines you ate: logged as meals with the spend.
  const en = useEnergy();
  const [mealRows, setMealRows] = useState<ReceiptMealRow[]>([]);
  const receiptNames = useRef<string[]>([]);
  const autoNote = useRef('');
  const updateMeal = (key: string, patch: Partial<ReceiptMealRow>) => setMealRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  // Dish photos on the meal cards: preview URLs to free, and the latest read per card.
  const dishUrls = useRef<Set<string>>(new Set());
  const dishSeq = useRef<Record<string, number>>({});
  useEffect(
    () => () => {
      dishUrls.current.forEach((u) => URL.revokeObjectURL(u));
      dishUrls.current.clear();
    },
    [],
  );

  /** A photo of one dish: show it, read its nutrition (same AI as a Food meal photo) and keep typed numbers. */
  async function onDishPhoto(key: string, file: File | null) {
    const row = mealRows.find((r) => r.key === key);
    if (!row) return;
    const seq = (dishSeq.current[key] = (dishSeq.current[key] ?? 0) + 1);
    if (row.photoUrl) {
      URL.revokeObjectURL(row.photoUrl);
      dishUrls.current.delete(row.photoUrl);
    }
    if (!file) return updateMeal(key, { photo: undefined, photoUrl: undefined, photoState: undefined });
    const url = URL.createObjectURL(file);
    dishUrls.current.add(url);
    const cfg = config.mode === 'sheets' && config.url ? { url: config.url, passcode: config.passcode } : null;
    updateMeal(key, { photo: file, photoUrl: url, photoState: cfg ? 'reading' : 'failed' });
    if (!cfg) return;
    const stale = () => dishSeq.current[key] !== seq;
    try {
      const img = await prepareImage(file, 1024, 0.7);
      const m = await scanDishPhoto(cfg, img.data, img.mime, row.name, row.qty > 0 ? row.qty : 1);
      if (stale()) return;
      if (!m) return updateMeal(key, { photoState: 'failed' });
      setMealRows((rs) =>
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
      if (!stale()) updateMeal(key, { photoState: 'failed' });
    }
  }
  useEffect(
    () => () => {
      scanToken.current++;
      timers.current.forEach((t) => window.clearTimeout(t));
      if (raf.current) cancelAnimationFrame(raf.current);
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    },
    [],
  );
  // Opened by pressing and holding the round + button: read that photo now. The timer (cancelled on
  // cleanup) keeps React's dev double-mount from scanning twice or revoking the photo preview.
  useEffect(() => {
    if (!scanFile) return;
    const t = window.setTimeout(() => void onPhoto(scanFile), 0);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const catKind: EntryKind = kind === 'income' ? 'income' : 'expense';
  const category = kind === 'expense' ? expenseCat : kind === 'income' ? incomeCat : billCat;
  const setCategory = kind === 'expense' ? setExpenseCat : kind === 'income' ? setIncomeCat : setBillCat;
  const value = amountValue(amount);
  const sen = Math.round(value * 100);
  const sum = isSum(amount);

  const catList = useMemo(() => {
    const used =
      catKind === 'expense'
        ? tables.expenses.map((e) => e.category).concat((tables.bills ?? []).map((b) => b.category))
        : (tables.incomes ?? []).map((i) => i.source);
    const opts = catOptions(catKind === 'expense' ? orderedCats : INCOME_SOURCES, prefs, catKind, used);
    if (category && !opts.some((o) => o.name.toLowerCase() === category.toLowerCase())) opts.push({ name: category, custom: false });
    return opts;
  }, [catKind, prefs, tables.expenses, tables.incomes, tables.bills, category, orderedCats]);
  const catOpt = catList.find((o) => o.name.toLowerCase() === category.toLowerCase());
  const { icon: CatIcon, color: catColor } = entryCatStyle(catKind, category, catOpt?.icon);

  const paymentExtras = usePaymentExtras(prefs, payment);
  const accounts = accountOptions(prefs, usedAccounts, account);
  const linkedMeals = expense?.id ? tables.meals.filter((m) => m.expenseId === expense.id) : [];
  const savedBill = bill?.id ? (tables.bills ?? []).find((b) => b.id === bill.id) ?? (bill as Bill) : null;

  function press(key: string) {
    if (key === '=') {
      setAmount(amountText(amountValue(amount)));
      setCalc(false);
      return;
    }
    setAmount((a) => pressKey(a, key));
  }

  function locate() {
    if (!('geolocation' in navigator)) return toast('Location isn’t available on this device');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude: lat, longitude: lon } = pos.coords;
        const fallback = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
        try {
          const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1&accept-language=en`);
          const name = res.ok ? shortPlaceName(await res.json()) : '';
          setLocation(name || fallback);
        } catch {
          setLocation(fallback);
        } finally {
          setLocating(false);
        }
      },
      () => {
        setLocating(false);
        toast('Couldn’t get your location');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  }

  // ---- Receipt scan: photo -> AI -> fill this expense, one field after another.

  function later(ms: number, fn: () => void) {
    timers.current.push(window.setTimeout(fn, ms));
  }

  function flashField(key: FillKey) {
    setFlash((s) => new Set(s).add(key));
    later(1150, () =>
      setFlash((s) => {
        const next = new Set(s);
        next.delete(key);
        return next;
      }),
    );
  }

  function countAmount(target: number, still: boolean) {
    if (still) return setAmount(amountText(target));
    const t0 = performance.now();
    const tick = (now: number) => {
      const t = (now - t0) / 700;
      if (t >= 1) {
        raf.current = undefined;
        setAmount(amountText(target));
        return;
      }
      setAmount(countUp(target, t).toFixed(2));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
  }

  function applyFill(fill: ReceiptFill) {
    const still = reducedMotion();
    const steps: [FillKey, () => void][] = [];
    if (fill.amount > 0) steps.push(['amount', () => countAmount(fill.amount, still)]);
    if (fill.merchant) steps.push(['merchant', () => setMerchant(fill.merchant)]);
    if (fill.date)
      steps.push([
        'date',
        () => {
          setDate(fill.date!);
          if (fill.time) setTime(fill.time);
        },
      ]);
    if (fill.category) steps.push(['category', () => setExpenseCat(fill.category!)]);
    if (fill.note) steps.push(['note', () => setNote((n) => (n.trim() ? n : fill.note))]);
    steps.forEach(([key, run], i) =>
      later(still ? 0 : 120 + i * 280, () => {
        run();
        if (!still) flashField(key);
      }),
    );
    if (!steps.length) toast('Couldn’t find a total on that receipt. Fill it in yourself.');
  }

  async function onPhoto(file: File | undefined) {
    if (!file) return;
    const token = ++scanToken.current;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    const url = URL.createObjectURL(file);
    urlRef.current = url;
    setKind('expense');
    setCalc(false);
    setScan({ url, status: 'reading' });
    setMealRows([]);
    const fail = (msg: string) => {
      if (token !== scanToken.current) return;
      setScan((s) => (s ? { ...s, status: 'error' } : s));
      toast(msg);
    };
    if (!(config.mode === 'sheets' && config.url)) return fail(`Receipt reading needs a connected Google Sheet. ${AI_SETUP_HINT}`);
    try {
      // Receipts are long and narrow: a little more resolution keeps small print readable.
      const img = await prepareImage(file, 1400, 0.75);
      const res = await api.parseReceipt({ url: config.url, passcode: config.passcode }, img.data, img.mime);
      if (token !== scanToken.current) return;
      setScan((s) => (s ? { ...s, status: 'done' } : s));
      const fill = receiptToFill(res.receipt, orderedCats, today);
      autoNote.current = fill.note;
      applyFill(fill);
      startMeals(res.receipt, token);
    } catch (e) {
      fail(friendlyAiError((e as Error)?.message, 'Couldn’t read the receipt. Fill it in yourself.'));
    }
  }

  /** Food lines on the receipt get a "Log as meal" card; missing nutrition comes from the free AI estimate. */
  function startMeals(r: ParsedReceipt, token: number) {
    receiptNames.current = (r.items ?? []).map((l) => l?.name?.trim() ?? '').filter(Boolean);
    const foods = tables.foods.filter((f) => !f.memberId || f.memberId === memberId).map(toRef);
    const rows: ReceiptMealRow[] = receiptMealLines(r, newId, foods).map((l) => ({
      ...l,
      lookup: l.kcal != null ? 'suggested' : 'looking',
      basis: l.kcal != null ? (l.qty > 1 ? `${l.qty} × ${l.servingLabel}` : l.servingLabel) : undefined,
    }));
    const cfg = config.mode === 'sheets' && config.url ? { url: config.url, passcode: config.passcode } : null;
    setMealRows(cfg ? rows : rows.map((x) => (x.lookup === 'looking' ? { ...x, lookup: 'none' } : x)));
    if (!cfg) return;
    for (const row of rows) {
      if (row.lookup !== 'looking') continue;
      const done = (patch: Partial<ReceiptMealRow>) => {
        if (token !== scanToken.current) return;
        // Never overwrite numbers the person has started typing.
        setMealRows((rs) => rs.map((x) => (x.key === row.key && x.lookup === 'looking' ? { ...x, ...patch } : x)));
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
  }

  function removePhoto() {
    scanToken.current++;
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
    setScan(null);
    setMealRows([]);
  }

  // ---- Save / delete

  function save() {
    if (sen <= 0) return;
    const ownerId = init.memberId || memberId;
    if (kind === 'bill') {
      if (!billName.trim()) {
        toast('Name the bill, e.g. TNB');
        nameRef.current?.focus();
        return;
      }
      const row = buildBillRow(
        { id: bill?.id, name: billName, amountSen: sen, category: billCat, merchant, paymentMethod: payment, frequency, nextDue, active: remind, scope, memberId: ownerId, notes: note },
        newId,
      );
      commitWithUndo([{ t: 'upsert', table: 'bills', row: { ...row } }], isNew ? `${row.name} added` : 'Bill updated');
      onClose();
      return;
    }
    const ts = fromFormFields(date || start.date, time || '12:00', TZ);
    if (ts == null) return toast('Pick a valid date');
    if (kind === 'expense') {
      const id = expense?.id ?? newId();
      const cat = expenseCat.trim() || 'Other';
      const row: Expense = {
        id,
        memberId: ownerId,
        scope,
        ts,
        item: note.trim() || cat,
        merchant: merchant.trim(),
        category: cat,
        amountSen: sen,
        currency: 'MYR',
        paymentMethod: payment.trim(),
        account: account.trim(),
        location: location.trim(),
        ...(expense?.id ? {} : { source: scan?.status === 'done' ? 'receipt' : 'manual' }),
      };
      const alert = checkBudget({ removeId: id, add: { id, ts, amountSen: sen, category: cat, scope, memberId: ownerId } });
      const eaten = isNew && scan?.status === 'done' ? mealRows.filter((r) => r.on) : [];
      if (eaten.length) {
        // Lines not logged as meals stay on the receipt spend; its text then lists just those.
        const left = [...receiptNames.current];
        for (const r of eaten) {
          const i = left.indexOf(r.name);
          if (i >= 0) left.splice(i, 1);
        }
        const plan = planReceiptMeals({
          spend: row,
          lines: eaten,
          receiptLineCount: receiptNames.current.length,
          memberId: ownerId,
          tz: TZ,
          restItem: note.trim() && note.trim() !== autoNote.current ? undefined : namesNote(left),
          newId,
        });
        const n = plan.mealIds.length;
        commitWithUndo(plan.ops, withAlert(`Added ${formatRM(sen)} · ${n} meal${n === 1 ? '' : 's'} logged`, alert));
        // Dish photos go straight onto their meals (mealIds follow the switched-on lines), unless
        // "keep meal photos" is off: then the photo was only used to read the macros.
        const keepPhotos = tables.foodProfiles.find((p) => p.id === memberId)?.keepMealPhotos !== false;
        const withPhoto = keepPhotos ? eaten.map((r, i) => ({ r, id: plan.mealIds[i] })).filter((x): x is { r: ReceiptMealRow; id: string } => !!x.r.photo && !!x.id) : [];
        for (const { r, id } of withPhoto)
          void attachPhotoTo({ table: 'meals', field: 'photoUrl', id, name: r.name, file: r.photo!, maxSide: 800, quality: 0.7 }).catch((e: Error) =>
            toast(`Photo not saved: ${e.message}`),
          );
        const needPhoto = eaten.map((r, i) => (r.photo ? null : plan.mealIds[i])).filter((id): id is string => !!id);
        const firstNeed = eaten.find((r) => !r.photo);
        if (needPhoto.length && firstNeed) onMealsSaved?.(needPhoto, firstNeed.name);
      } else {
        commitWithUndo([{ t: 'upsert', table: 'expenses', row: { ...row } }], withAlert(isNew ? `Added ${formatRM(sen)}` : 'Spend updated', alert));
      }
    } else {
      const row = {
        id: income?.id ?? newId(),
        ts,
        source: incomeCat.trim() || 'Other',
        amountSen: sen,
        paymentMethod: payment.trim(),
        account: account.trim(),
        location: location.trim(),
        scope,
        memberId: ownerId,
        notes: note.trim(),
      };
      commitWithUndo([{ t: 'upsert', table: 'incomes', row }], isNew ? `Income added: +${formatRM(sen)}` : 'Income updated');
    }
    onClose();
  }

  function remove(alsoMeals: boolean) {
    if (expense?.id) commitWithUndo(deleteExpenseOps(expense.id, tables.meals, alsoMeals), alsoMeals ? 'Spend and meal deleted' : 'Spend deleted');
    else if (income?.id) commitWithUndo([{ t: 'delete', table: 'incomes', id: income.id }], 'Income deleted');
    else if (bill?.id) commitWithUndo([{ t: 'delete', table: 'bills', id: bill.id }], 'Bill deleted');
    onClose();
  }

  function markPaid() {
    if (!savedBill) return;
    const id = newId();
    const now = Date.now();
    const ops = markBillPaidOps(savedBill, now, today, memberId, id);
    const alert = checkBudget({ add: { id, ts: now, amountSen: savedBill.amountSen, category: savedBill.category || 'Bills & Utilities', scope: savedBill.scope, memberId } });
    const next = ops[1]?.t === 'upsert' ? String(ops[1].row.nextDue ?? '') : '';
    commitWithUndo(ops, withAlert(`${savedBill.name} paid${next ? ` · next due ${formatDate(next)}` : ''}`, alert));
    onClose();
  }

  const title = `${isNew ? 'Add' : 'Edit'} ${kind}`;
  const scopeOptions: { value: SpendScope; label: string }[] =
    kind === 'expense'
      ? [
          { value: 'personal', label: 'Just me' },
          { value: 'household', label: 'Household' },
        ]
      : kind === 'income'
        ? [
            { value: 'personal', label: 'Mine' },
            { value: 'household', label: 'Household' },
          ]
        : [
            { value: 'household', label: 'Household' },
            { value: 'personal', label: 'Mine' },
          ];
  const scopeLabel = kind === 'expense' ? 'For' : 'Whose';
  const scopeAria = kind === 'expense' ? 'Who is it for?' : kind === 'income' ? 'Whose income?' : 'Whose bill?';
  const rowCls = 'flex min-h-[52px] items-center gap-3 px-4';
  const fieldCls = 'h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3';
  const roundBtn = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bg text-ink-2 active:opacity-60 disabled:opacity-30';
  const sideBtn = 'flex h-9 w-9 shrink-0 items-center justify-center rounded-full active:opacity-60';
  const lit = (k: FillKey) => flash.has(k) && 'money-fill';
  const canScan = isNew && kind === 'expense';
  const reading = scan?.status === 'reading';

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      tall
      header={
        <div className="px-4 pb-3 pt-2">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center">
            <button type="button" onClick={onClose} className="h-11 justify-self-start px-1 text-[17px] text-ink-2">
              Cancel
            </button>
            <h3 className="text-[17px] font-semibold first-letter:uppercase">{title}</h3>
            <button type="button" onClick={save} disabled={sen <= 0} className="h-11 justify-self-end px-1 text-[17px] font-semibold text-accent disabled:opacity-35">
              Save
            </button>
          </div>
          {isNew && (
            <div className="mt-2 flex rounded-[9px] bg-muted p-0.5" role="radiogroup" aria-label="Type">
              {(['expense', 'income', 'bill'] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="radio"
                  aria-checked={kind === k}
                  onClick={() => {
                    setKind(k);
                    if (k === 'bill') setScope((s) => (bill ? s : 'household'));
                  }}
                  className={cx(
                    'h-8 flex-1 rounded-[7px] text-[15px] font-medium capitalize transition-[background-color,color,box-shadow]',
                    kind === k ? 'bg-surface font-semibold text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]' : 'text-ink',
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          )}
        </div>
      }
    >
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
          void onPhoto(e.target.files?.[0]);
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
          void onPhoto(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Amount: the side slots are the same width in every mode, so RM never moves. */}
      <div className="flex flex-col items-center pb-1 pt-6">
        <div className="flex h-[60px] w-full items-center justify-center gap-2">
          <span className="w-[76px] shrink-0" aria-hidden="true" />
          <div
            className={cx('flex min-w-0 flex-1 items-baseline justify-center gap-2 rounded-xl px-1', lit('amount'))}
            onClick={() => !calc && amountRef.current?.focus()}
          >
            <span className="font-rounded text-[26px] font-semibold text-ink-3">RM</span>
            <input
              ref={amountRef}
              value={amount}
              readOnly={calc}
              inputMode={calc ? 'none' : 'decimal'}
              name="amount"
              autoComplete="off"
              aria-label="Amount in RM"
              placeholder="0.00"
              onChange={(e) => setAmount(cleanAmount(e.target.value))}
              onBlur={() => !calc && setAmount((a) => (a ? settlePriceText(a) : a))}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              style={{ width: `${Math.max(4, amount.length || 4) + 0.5}ch`, fontSize: amountFontPx(amount || '0.00') }}
              className={cx(
                'font-rounded min-w-0 max-w-full bg-transparent text-left font-semibold tabular-nums tracking-tight outline-none placeholder:text-ink-3',
                kind === 'income' ? 'text-ok' : 'text-ink',
              )}
            />
          </div>
          <div className="flex w-[76px] shrink-0 items-center justify-end gap-1">
            {canScan ? (
              <button type="button" onClick={() => setScanAsk(true)} disabled={reading} aria-label="Scan receipt" className={cx(sideBtn, 'bg-muted text-ink-2 disabled:opacity-50')}>
                <ReceiptText size={18} />
              </button>
            ) : (
              <span className="h-9 w-9 shrink-0" aria-hidden="true" />
            )}
            <button
              type="button"
              onClick={() => {
                if (calc) setAmount(amountText(amountValue(amount)));
                setCalc((v) => !v);
                amountRef.current?.blur();
              }}
              aria-label={calc ? 'Close calculator' : 'Open calculator'}
              aria-pressed={calc}
              className={cx(sideBtn, calc ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2')}
            >
              <Calculator size={18} />
            </button>
          </div>
        </div>
        {calc && <p className="mt-1 h-5 text-[15px] tabular-nums text-ink-3">{sum ? `= ${formatRM(sen)}` : ''}</p>}
      </div>

      {kind === 'expense' && scan && (
        <div className="mt-2 overflow-hidden rounded-2xl bg-muted" role="status" aria-live="polite">
          {reading ? (
            <div className="relative h-48 w-full overflow-hidden bg-bg">
              <img src={scan.url} alt="Receipt being read" className="h-full w-full object-contain" />
              <div className="money-shimmer pointer-events-none absolute inset-0 bg-gradient-to-b from-transparent via-accent/15 to-transparent" aria-hidden="true" />
              <div className="money-scanline pointer-events-none absolute inset-x-0 h-0.5 bg-accent" aria-hidden="true" />
              <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-2 bg-black/55 py-2 text-[15px] font-medium text-white">
                <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                Reading receipt…
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 p-2">
              <img src={scan.url} alt="Receipt photo" className="h-14 w-11 shrink-0 rounded-lg bg-bg object-cover" />
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-medium text-ink">{scan.status === 'done' ? 'Filled from receipt' : 'Couldn’t read the receipt'}</p>
                <p className="text-[13px] text-ink-3">{scan.status === 'done' ? 'Check the details below' : 'Fill in the details yourself'}</p>
              </div>
              <button type="button" onClick={() => setScanAsk(true)} aria-label="Scan again" className={roundBtn}>
                <RotateCcw size={16} />
              </button>
              <button type="button" onClick={removePhoto} aria-label="Remove photo" className={roundBtn}>
                <X size={16} />
              </button>
            </div>
          )}
        </div>
      )}

      {kind === 'expense' && isNew && scan?.status === 'done' && mealRows.length > 0 && (
        <>
          <SectionLabel>Food on this receipt</SectionLabel>
          <ReceiptMeals rows={mealRows} en={en} onChange={updateMeal} onPhoto={(k, f) => void onDishPhoto(k, f)} />
          <p className="mt-2 px-1 text-[13px] text-ink-3">
            {mealRows.some((r) => r.on) ? 'Saved to Food as meals with their prices. Tap the numbers to check them, or add a photo of the dish.' : 'Turn on Log as meal to add it to Food.'}
          </p>
        </>
      )}

      {calc && (
        <div className="mt-2 grid grid-cols-4 gap-2 rounded-2xl bg-muted p-2" role="group" aria-label="Calculator">
          {KEYS.map((k) => {
            const op = '÷×−+'.includes(k);
            return (
              <button
                key={k}
                type="button"
                onClick={() => press(k)}
                aria-label={k === '⌫' ? 'Delete' : k === 'C' ? 'Clear' : k}
                className={cx(
                  'flex h-12 items-center justify-center rounded-lg text-[20px] font-medium tabular-nums active:opacity-60',
                  k === '=' ? 'row-span-2 h-auto bg-accent text-accent-ink' : op ? 'bg-accent-soft text-accent' : k === 'C' || k === '⌫' ? 'bg-bg text-ink-2' : 'bg-surface text-ink',
                  k === '0' && 'col-span-2',
                )}
              >
                {k === '⌫' ? <Delete size={20} /> : k}
              </button>
            );
          })}
        </div>
      )}

      <SectionLabel>Category</SectionLabel>
      <button type="button" onClick={() => setPicker(true)} className={cx(rowCls, 'w-full rounded-2xl bg-muted text-left active:opacity-80', lit('category'))}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white" style={{ background: catColor }}>
          <CatIcon size={18} aria-hidden="true" />
        </span>
        <span className="text-[17px] text-ink-2">Category</span>
        <span className="min-w-0 flex-1 truncate text-right text-[16px] font-medium text-ink">{category}</span>
        <ChevronRight size={18} className="shrink-0 text-ink-3" aria-hidden="true" />
      </button>

      <SectionLabel>Payment</SectionLabel>
      <PaymentChips
        value={payment}
        extras={paymentExtras}
        order={payOrder.order}
        onSort={() => setSortPay(true)}
        onChange={setPayment}
        onAddCustom={(n) => savePrefs(saveName(prefs, 'payments', n))}
        onRename={(from, to) => savePrefs(renameName(prefs, 'payments', from, to))}
        onRemove={(n) => savePrefs(removeName(prefs, 'payments', n))}
      />

      {kind !== 'bill' && (
        <>
          <SectionLabel>Account</SectionLabel>
          <AccountChips
            value={account}
            accounts={accounts}
            onChange={setAccount}
            onAdd={(n) => savePrefs(saveName(prefs, 'accounts', n))}
            onRename={(from, to) => savePrefs(renameName(prefs, 'accounts', from, to))}
            onRemove={(n) => savePrefs(removeName(prefs, 'accounts', n))}
          />
        </>
      )}

      <SectionLabel>Details</SectionLabel>
      <div className="divide-y divide-line overflow-hidden rounded-2xl bg-muted">
        {kind === 'bill' ? (
          <>
            <label className={rowCls}>
              <PenLine size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <input
                ref={nameRef}
                value={billName}
                onChange={(e) => setBillName(e.target.value)}
                placeholder="Name, e.g. TNB, Unifi, Netflix"
                aria-label="Bill name"
                autoComplete="off"
                className={fieldCls}
              />
            </label>
            <div className={rowCls}>
              <CalendarClock size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <span className="flex-1 text-base text-ink-2">Next due</span>
              <DateTimeInput
                variant="pill"
                mode="date"
                value={nextDue}
                min={nextDue < today ? nextDue : today}
                max={addDaysIso(today, 3 * 365)}
                onChange={setNextDue}
                aria-label="Next due"
              />
            </div>
            <label className={rowCls}>
              <Repeat size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <span className="flex-1 text-base text-ink-2">Repeats</span>
              <select
                value={frequency}
                onChange={(e) => setFrequency(e.target.value as BillFrequency)}
                aria-label="How often"
                className="h-8 appearance-none rounded-lg bg-bg px-3 text-right text-base text-ink outline-none"
              >
                {BILL_FREQUENCIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={rowCls}>
              <Store size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Merchant (optional)" aria-label="Merchant" autoComplete="off" list="money-entry-stores" className={fieldCls} />
            </label>
            <div className={rowCls}>
              <BellRing size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <span className="flex-1 text-base text-ink-2">Remind me</span>
              <button
                type="button"
                role="switch"
                aria-checked={remind}
                aria-label="Remind me when it’s due"
                onClick={() => setRemind((v) => !v)}
                className={cx('relative h-[31px] w-[51px] shrink-0 rounded-full transition-colors duration-200', remind ? 'bg-[#34c759] dark:bg-[#30d158]' : 'bg-muted')}
              >
                <span className={cx('absolute left-[2px] top-[2px] h-[27px] w-[27px] rounded-full bg-white shadow-[0_3px_8px_rgba(0,0,0,0.15),0_3px_1px_rgba(0,0,0,0.06)] transition-transform duration-200', remind && 'translate-x-5')} />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={cx(rowCls, lit('date'))}>
              <CalendarDays size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <span className="flex-1 text-base text-ink-2">Date &amp; time</span>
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
            <div className={rowCls}>
              <MapPin size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <input value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Location" aria-label="Location" autoComplete="off" className={fieldCls} />
              {location && !locating && (
                <button type="button" onClick={() => setLocation('')} aria-label="Clear location" className={roundBtn}>
                  <X size={16} />
                </button>
              )}
              <button type="button" onClick={locate} disabled={locating} aria-label="Use my location" className={cx(roundBtn, 'text-accent disabled:opacity-100')}>
                {locating ? <Loader2 size={16} className="animate-spin" /> : <LocateFixed size={16} />}
              </button>
            </div>
            {kind === 'expense' && (
              <label className={cx(rowCls, lit('merchant'))}>
                <Store size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
                <input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Shop" aria-label="Shop" autoComplete="off" list="money-entry-stores" className={fieldCls} />
              </label>
            )}
          </>
        )}
        <div className={rowCls}>
          <Users size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
          <span className="flex-1 text-base text-ink-2">{scopeLabel}</span>
          <div className="flex rounded-[9px] bg-muted p-0.5" role="radiogroup" aria-label={scopeAria}>
            {scopeOptions.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={scope === o.value}
                onClick={() => setScope(o.value)}
                className={cx('h-7 rounded-[7px] px-3 text-[13px] font-medium', scope === o.value ? 'bg-surface text-ink shadow-[0_3px_8px_rgba(0,0,0,0.12),0_3px_1px_rgba(0,0,0,0.04)] dark:bg-[#636366]' : 'text-ink')}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <datalist id="money-entry-stores">
        {stores.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {kind === 'bill' && (
        <p className="mt-2 text-[13px] text-ink-3">
          {remind ? 'Shows in the daily “Bills due” reminder (Settings › Notifications)' : 'Paused: no reminder and left out of the monthly bills total'}
        </p>
      )}

      {noteOpen || note ? (
        <label className={cx(rowCls, 'mt-3 rounded-2xl bg-muted', lit('note'))}>
          <NotebookPen size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
          <input
            value={note}
            autoFocus={noteOpen && !note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={kind === 'expense' ? 'Note (e.g. lunch at mamak)' : 'Note'}
            aria-label="Note"
            autoComplete="off"
            className={fieldCls}
          />
          {note && (
            <button type="button" onClick={() => setNote('')} aria-label="Clear note" className={roundBtn}>
              <X size={16} />
            </button>
          )}
        </label>
      ) : (
        <button type="button" onClick={() => setNoteOpen(true)} className="mt-3 inline-flex h-10 items-center gap-2 rounded-full px-1 text-[15px] font-medium text-accent active:opacity-70">
          <Plus size={17} aria-hidden="true" />
          Add note
        </button>
      )}

      {!isNew && kind === 'bill' && savedBill && savedBill.active !== false && (
        <button
          type="button"
          onClick={markPaid}
          className={buttonClass('filled', 'lg', 'mt-5 w-full')}
        >
          <Check size={17} aria-hidden="true" />
          Mark paid · {formatRM(Number(savedBill.amountSen) || 0)}
        </button>
      )}

      {!isNew &&
        (asking ? (
          <div className="mt-5 space-y-2">
            <p className="text-sm text-ink-2">This spend is linked to a logged meal. Delete the meal too?</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="outline" onClick={() => remove(false)}>
                Spend only
              </Button>
              <Button variant="danger" onClick={() => remove(true)}>
                Both
              </Button>
            </div>
            <Button variant="ghost" className="w-full" onClick={() => setAsking(false)}>
              Cancel
            </Button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => (linkedMeals.length ? setAsking(true) : remove(false))}
            className={buttonClass('destructive', 'lg', cx('w-full', kind === 'bill' && savedBill?.active !== false ? 'mt-2' : 'mt-5'))}
          >
            <Trash2 size={17} aria-hidden="true" />
            Delete {kind}
          </button>
        ))}
      <div className="h-2" />

      {scanAsk && (
        <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Scan receipt">
          <div className="animate-fade absolute inset-0 bg-black/40" onClick={() => setScanAsk(false)} />
          <div className="animate-sheet pb-safe relative w-full max-w-lg px-2 pb-2">
            <div className="divide-y divide-line overflow-hidden rounded-[14px] bg-surface">
              <p className="px-4 py-3 text-center text-[13px] text-ink-3">Scan a receipt to fill in this expense</p>
              <button
                type="button"
                onClick={() => {
                  takeRef.current?.click();
                  setScanAsk(false);
                }}
                className="h-14 w-full text-[20px] text-accent active:bg-muted"
              >
                Take photo
              </button>
              <button
                type="button"
                onClick={() => {
                  chooseRef.current?.click();
                  setScanAsk(false);
                }}
                className="h-14 w-full text-[20px] text-accent active:bg-muted"
              >
                Choose photo
              </button>
            </div>
            <button type="button" onClick={() => setScanAsk(false)} className="mt-2 h-14 w-full rounded-[14px] bg-surface text-[20px] font-semibold text-accent active:bg-muted">
              Cancel
            </button>
          </div>
        </div>
      )}

      <CategoryPicker
        open={picker}
        kind={catKind}
        value={category}
        options={catList}
        prefs={prefs}
        onSavePrefs={(next) => {
          savePrefs(next);
          // The picked category was removed: fall back to the first one left.
          const hidden = (catKind === 'expense' ? next.hiddenExpenseCats : next.hiddenIncomeCats) ?? [];
          if (hidden.some((h) => h.toLowerCase() === category.toLowerCase())) {
            const left = catOptions(catKind === 'expense' ? orderedCats : INCOME_SOURCES, next, catKind);
            setCategory(left[0]?.name ?? 'Other');
          }
        }}
        onPick={setCategory}
        onRenamed={(from, to) => {
          if (from.toLowerCase() === category.toLowerCase()) setCategory(to);
        }}
        onClose={() => setPicker(false)}
      />
      {sortPay && (
        <ArrangeSheet
          title="Sort payment methods"
          hint="Drag to set the order of the payment chips"
          entries={paymentList(paymentExtras, payOrder.order).map((p) => {
            const Icon = PAY_ICONS[p] ?? Wallet;
            return { key: p.toLowerCase(), label: p, icon: <Icon size={18} /> };
          })}
          order={paymentList(paymentExtras, payOrder.order).map((p) => p.toLowerCase())}
          onReorder={(ids) => payOrder.save(ids)}
          onReset={payOrder.reset}
          onClose={() => setSortPay(false)}
        />
      )}
    </Sheet>
  );
}

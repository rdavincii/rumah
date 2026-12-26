// One sheet to add or edit an expense, an income or a repeat bill: big RM amount with a calculator
// (the receipt button hands the photo to the shared receipt screen), category picker, payment /
// account chips and a details card. A receipt spend shows its lines (groceries / meals / other).
import { useMemo, useRef, useState } from 'react';
import { DotSpinner } from '@/components/Dots';
import {
  BellRing,
  Calculator,
  CalendarClock,
  CalendarDays,
  Check,
  MoreHorizontal,
  Delete,
  LocateFixed,
  MapPin,
  NotebookPen,
  PenLine,
  Plus,
  ReceiptText,
  Repeat,
  Store,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { useKnownStores } from '@/components/BuySheet';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, DateTimeInput, Sheet, buttonClass, cx, SwitchTrack } from '@/components/ui';
import { formatDate } from '@/lib/dates';
import { formatRM, senToInput } from '@/lib/food/money';
import { settlePriceText } from '@/lib/price';
import { deleteExpenseOps } from '@/lib/food/ops';
import { dayKey, fromFormFields, toFormFields } from '@/lib/food/time';
import { type Expense, type ExpenseLine, type SpendScope } from '@/lib/food/types';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { BILL_FREQUENCIES, INCOME_SOURCES, addDaysIso, type Bill, type BillFrequency, type Income } from '@/lib/money';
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
import { entryCatIcon } from './catIcons';
import { receiptWithPhoto } from '@/lib/receiptPhotos';
import { ReceiptPhotoRow } from './ReceiptPhotoRow';
import { StatementLineRow } from './StatementLineRow';
import { AccountChips, PAY_ICONS, PaymentChips, paymentList } from './EntryChips';
import { ArrangeSheet } from '@/components/Arrange';
import { useListOrder } from '@/lib/order';
import { DotAmount } from '@/components/DotAmount';
import { buildBillRow } from './entryHelpers';
import { adjustmentLine, markBillPaidOps, movesStock, receiptSpendDeleteOps } from './model';
import { mealStockBackOps } from '@/lib/food/inventoryParts';
import { useMoneyPrefs, usePaymentExtras, useUsedAccounts } from './prefs';
import { ReceiptLinesCard } from './ReceiptLinesCard';
import { TZ, useBudgetCheck, withAlert } from './shared';

type Mode = EntryKind | 'bill';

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
}: {
  expense?: Partial<Expense>;
  income?: Partial<Income>;
  /** A bill to add (`{ scope }`) or edit. */
  bill?: Partial<Bill>;
  memberId: string;
  onClose: () => void;
}) {
  const { tables } = useApp();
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
  const [merchant, setMerchant] = useState(expense?.merchant ?? income?.from ?? bill?.merchant ?? '');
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

  // Receipt scan: the photo goes to the shared receipt screen (one spend with its lines).
  const [scanAsk, setScanAsk] = useState(false);
  const takeRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLInputElement>(null);
  const sheets = useSheets();
  function scanPhoto(file: File | undefined) {
    if (!file) return;
    onClose();
    sheets.openReceipt({ file, from: 'money', scope: scope === 'household' ? 'household' : undefined });
  }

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
  // Seven to tap straight away; the chosen one is always among them. The rest are under More.
  const quickCats = catOpt && !catList.slice(0, 7).includes(catOpt) ? [catOpt, ...catList.slice(0, 6)] : catList.slice(0, 7);

  const paymentExtras = usePaymentExtras(prefs, payment);
  const accounts = accountOptions(prefs, usedAccounts, account);
  const linkedMeals = expense?.id ? tables.meals.filter((m) => m.expenseId === expense.id) : [];
  const savedBill = bill?.id ? (tables.bills ?? []).find((b) => b.id === bill.id) ?? (bill as Bill) : null;
  // A receipt spend's lines (groceries / meals / other). Editing the total keeps them; when they no
  // longer add up the card says so and offers an Other line for the difference.
  const savedExpense = expense?.id ? tables.expenses.find((e) => e.id === expense.id) : undefined;
  const [receiptLines, setReceiptLines] = useState<ExpenseLine[]>(() => (Array.isArray(savedExpense?.lines) ? savedExpense.lines : []));
  const [linesEdited, setLinesEdited] = useState(false);
  function addAdjustment() {
    const diff = sen - receiptLines.reduce((s, l) => s + (Number(l.totalSen) || 0), 0);
    if (!diff) return;
    setReceiptLines((ls) => [...ls, adjustmentLine(diff)]);
    setLinesEdited(true);
  }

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
        ...(expense?.id ? {} : { source: 'manual' }),
        // Lines edited here (an adjustment added); otherwise the saved lines stay as they are.
        ...(linesEdited ? { lines: receiptLines } : {}),
      };
      const alert = checkBudget({ removeId: id, add: { id, ts, amountSen: sen, category: cat, scope, memberId: ownerId } });
      commitWithUndo([{ t: 'upsert', table: 'expenses', row: { ...row } }], withAlert(isNew ? `Added ${formatRM(sen)}` : 'Spend updated', alert));
    } else {
      const row = {
        id: income?.id ?? newId(),
        ts,
        source: incomeCat.trim() || 'Other',
        from: merchant.trim(),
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
    if (expense?.id) {
      const mealStock = alsoMeals ? tables.meals.filter((m) => m.expenseId === expense.id).flatMap((m) => mealStockBackOps(m, tables)) : [];
      const ops = [...deleteExpenseOps(expense.id, tables.meals, alsoMeals), ...mealStock, ...receiptSpendDeleteOps(savedExpense, tables)];
      commitWithUndo(ops, `${alsoMeals ? 'Spend and meal deleted' : 'Spend deleted'}${movesStock(ops) ? '. Stock updated.' : ''}`);
    } else if (income?.id) commitWithUndo([{ t: 'delete', table: 'incomes', id: income.id }], 'Income deleted');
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
    commitWithUndo(ops, withAlert(`${savedBill.name} paid${next ? `, next due ${formatDate(next)}` : ''}`, alert));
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
  const canScan = isNew && kind === 'expense';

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
            <div className="mt-2 flex rounded-xl bg-muted p-0.5" role="radiogroup" aria-label="Type">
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
                    'h-8 flex-1 rounded-[9px] text-[15px] font-medium capitalize transition-[background-color,color,box-shadow]',
                    kind === k ? 'bg-thumb font-semibold text-ink shadow-[0_1px_3px_var(--shade)]' : 'text-ink',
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
      <input
        ref={takeRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(e) => {
          scanPhoto(e.target.files?.[0]);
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
          scanPhoto(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Amount: the side slots are the same width in every mode, so RM never moves. */}
      <div className="flex flex-col items-center pb-1 pt-6">
        <div className="flex h-[60px] w-full items-center justify-center gap-2">
          <span className="w-[76px] shrink-0" aria-hidden="true" />
          <div
            className="flex min-w-0 flex-1 items-center justify-center gap-2.5 px-1"
            onClick={() => !calc && amountRef.current?.focus()}
          >
            <span className="self-end pb-1 text-lg font-medium leading-none text-ink-2">RM</span>
            <DotAmount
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
              tone={kind === 'income' ? 'text-ok' : 'text-lit'}
            />
          </div>
          <div className="flex w-[76px] shrink-0 items-center justify-end gap-1">
            {canScan ? (
              <button type="button" onClick={() => setScanAsk(true)} aria-label="Scan receipt" className={cx(sideBtn, 'bg-muted text-ink-2')}>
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
        {calc && <p className="mt-1 h-5 text-[15px] text-ink-3">{sum ? `= ${formatRM(sen)}` : ''}</p>}
      </div>

      {kind === 'expense' && receiptWithPhoto(tables.receipts, expense?.receiptId) && <ReceiptPhotoRow receiptId={expense!.receiptId!} />}
      {kind !== 'bill' && <StatementLineRow row={expense ?? income} onOpen={onClose} />}
      {kind === 'expense' && receiptLines.length > 0 && (
        <ReceiptLinesCard expense={{ amountSen: sen }} lines={receiptLines} onAdjust={addAdjustment} onOpen={onClose} />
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
                  'flex h-12 items-center justify-center rounded-lg text-[20px] font-medium active:opacity-60',
                  k === '=' ? 'row-span-2 h-auto bg-accent text-accent-ink' : op ? 'bg-accent-soft text-accent' : k === 'C' || k === '⌫' ? 'bg-surface text-ink-2' : 'bg-surface text-ink',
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
      <div className="grid grid-cols-4 gap-2">
        {quickCats.map((o) => {
          const on = o.name.toLowerCase() === category.toLowerCase();
          const Icon = entryCatIcon(catKind, o.name, o.icon);
          return (
            <button
              key={o.name}
              type="button"
              aria-pressed={on}
              onClick={() => setCategory(o.name)}
              className={cx('flex h-[72px] min-w-0 flex-col items-center justify-center gap-1.5 rounded-xl px-1', on ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2')}
            >
              <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
              <span className="line-clamp-2 text-center text-xs font-medium leading-[14px]">{o.name}</span>
            </button>
          );
        })}
        <button type="button" onClick={() => setPicker(true)} className="flex h-[72px] flex-col items-center justify-center gap-1.5 rounded-xl bg-muted text-ink-2">
          <MoreHorizontal size={20} strokeWidth={1.75} aria-hidden="true" />
          <span className="text-xs font-medium">More</span>
        </button>
      </div>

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
                className="h-8 appearance-none rounded-lg bg-surface px-3 text-right text-base text-ink outline-none"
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
                className="shrink-0 rounded-full"
              >
                <SwitchTrack on={remind} />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={cx(rowCls)}>
              <CalendarDays size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              {/* On another day the "Today" shortcut needs the room (a phone would cut the time off). */}
              <span className={cx('flex-1 text-base text-ink-2', date !== today && 'max-sm:sr-only')}>When</span>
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
                {locating ? <DotSpinner size={16} /> : <LocateFixed size={16} />}
              </button>
            </div>
            <label className={cx(rowCls)}>
              <Store size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
              <input
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                placeholder={kind === 'income' ? 'From (company or person)' : 'Shop or person'}
                aria-label={kind === 'income' ? 'From' : 'Shop or person'}
                autoComplete="off"
                list="money-entry-stores"
                className={fieldCls}
              />
            </label>
          </>
        )}
        <div className={rowCls}>
          <Users size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
          <span className="flex-1 text-base text-ink-2">{scopeLabel}</span>
          <div className="flex rounded-xl bg-muted p-0.5" role="radiogroup" aria-label={scopeAria}>
            {scopeOptions.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={scope === o.value}
                onClick={() => setScope(o.value)}
                className={cx('hit-44 h-7 rounded-[9px] px-3 text-[13px] font-medium', scope === o.value ? 'bg-thumb text-ink shadow-[0_1px_3px_var(--shade)]' : 'text-ink')}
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
          {remind ? 'Shows in the daily bills reminder. Turn that on in Settings, under Notifications.' : 'Paused. No reminder, and left out of the monthly total.'}
        </p>
      )}

      {noteOpen || note ? (
        <label className={cx(rowCls, 'mt-3 rounded-2xl bg-muted')}>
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
          Mark paid, {formatRM(Number(savedBill.amountSen) || 0)}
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
          <div className="animate-fade absolute inset-0 bg-scrim" onClick={() => setScanAsk(false)} />
          <div className="animate-sheet pb-safe relative w-full max-w-lg px-2 pb-2">
            <div className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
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
            <button type="button" onClick={() => setScanAsk(false)} className="mt-2 h-14 w-full rounded-xl bg-surface text-[20px] font-semibold text-accent active:bg-muted">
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

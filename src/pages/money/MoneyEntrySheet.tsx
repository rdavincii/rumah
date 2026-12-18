// One sheet to add or edit an expense or an income: big RM amount with a calculator, category
// picker, payment / account chips and a details card (date, time, note, location, shop, who for).
import { useMemo, useRef, useState } from 'react';
import {
  Calculator,
  CalendarDays,
  ChevronRight,
  Delete,
  Loader2,
  LocateFixed,
  MapPin,
  NotebookPen,
  Plus,
  ReceiptText,
  Store,
  Trash2,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useApp } from '@/app/state';
import { useKnownStores } from '@/components/BuySheet';
import { commitWithUndo, toast } from '@/components/toast';
import { DateTimeWheel, time12 } from '@/components/DateTimeWheel';
import { Button, Sheet, cx } from '@/components/ui';
import { formatRM, senToInput } from '@/lib/food/money';
import { deleteExpenseOps } from '@/lib/food/ops';
import { dayKey, fromFormFields, toFormFields } from '@/lib/food/time';
import { type Expense, type SpendScope } from '@/lib/food/types';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { INCOME_SOURCES, type Income } from '@/lib/money';
import {
  accountOptions,
  amountText,
  catOptions,
  cleanAmount,
  dayLabel,
  evalExpression,
  extraPayments,
  isSum,
  pressKey,
  removeName,
  renameName,
  saveName,
  shortPlaceName,
  uniqueNames,
  type EntryKind,
} from '@/lib/moneyForm';
import { newId } from '@/lib/ops';
import { CategoryPicker } from './CategoryPicker';
import { entryCatStyle } from './catIcons';
import { AccountChips, PAY_ICONS, PaymentChips, paymentList } from './EntryChips';
import { ArrangeSheet } from '@/components/Arrange';
import { useListOrder } from '@/lib/order';
import { useMoneyPrefs, useUsedAccounts } from './prefs';
import { TZ, useBudgetCheck, withAlert } from './shared';

const KEYS = ['C', '⌫', '÷', '×', '7', '8', '9', '−', '4', '5', '6', '+', '1', '2', '3', '=', '0', '.'];

function SectionLabel({ children }: { children: string }) {
  return <p className="mb-2 mt-5 px-1 text-[13px] font-medium text-ink-3">{children}</p>;
}

/** The amount text as a number (works out a sum like "12.50+3"). */
function amountValue(text: string): number {
  const v = evalExpression(text);
  return v != null && v > 0 ? v : 0;
}

export function MoneyEntrySheet({
  expense,
  income,
  memberId,
  onClose,
  onBill,
  onScan,
}: {
  expense?: Partial<Expense>;
  income?: Partial<Income>;
  memberId: string;
  onClose: () => void;
  /** New entries: the "Bill" toggle closes this sheet and opens the bill form. */
  onBill?: () => void;
  /** New expenses: an optional "Scan receipt" button. */
  onScan?: () => void;
}) {
  const { tables } = useApp();
  const checkBudget = useBudgetCheck();
  const [prefs, savePrefs] = useMoneyPrefs(memberId);
  const usedAccounts = useUsedAccounts();
  const stores = useKnownStores();
  const orderedCats = useExpenseCategories().list;
  const editId = expense?.id ?? income?.id;
  const isNew = !editId;
  const init = expense ?? income ?? {};
  const start = toFormFields(init.ts ?? Date.now(), TZ);
  const today = dayKey(Date.now(), TZ);

  const [kind, setKind] = useState<EntryKind>(income ? 'income' : 'expense');
  const [amount, setAmount] = useState(init.amountSen ? senToInput(init.amountSen) : '');
  const [calc, setCalc] = useState(false);
  const [expenseCat, setExpenseCat] = useState(expense?.category || 'Food & Drinks');
  const [incomeCat, setIncomeCat] = useState(income?.source || 'Salary');
  const [payment, setPayment] = useState(init.paymentMethod ?? '');
  const [account, setAccount] = useState(init.account ?? '');
  const [date, setDate] = useState(start.date);
  const [time, setTime] = useState(start.time || '12:00');
  const [wheel, setWheel] = useState(false);
  const [note, setNote] = useState(() => {
    if (income) return income.notes ?? '';
    const item = expense?.item ?? '';
    return item && item !== expense?.category ? item : '';
  });
  const [location, setLocation] = useState(init.location ?? '');
  const [merchant, setMerchant] = useState(expense?.merchant ?? '');
  const [scope, setScope] = useState<SpendScope>(init.scope ?? 'personal');
  const [picker, setPicker] = useState(false);
  const [locating, setLocating] = useState(false);
  const [asking, setAsking] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  const [sortPay, setSortPay] = useState(false);
  const payOrder = useListOrder('payments');
  const amountRef = useRef<HTMLInputElement>(null);

  const category = kind === 'expense' ? expenseCat : incomeCat;
  const setCategory = kind === 'expense' ? setExpenseCat : setIncomeCat;
  const value = amountValue(amount);
  const sen = Math.round(value * 100);
  const sum = isSum(amount);

  const catList = useMemo(() => {
    const used = kind === 'expense' ? tables.expenses.map((e) => e.category) : (tables.incomes ?? []).map((i) => i.source);
    const opts = catOptions(kind === 'expense' ? orderedCats : INCOME_SOURCES, prefs, kind, used);
    const cur = kind === 'expense' ? expenseCat : incomeCat;
    if (cur && !opts.some((o) => o.name.toLowerCase() === cur.toLowerCase())) opts.push({ name: cur, custom: false });
    return opts;
  }, [kind, prefs, tables.expenses, tables.incomes, expenseCat, incomeCat, orderedCats]);
  const catOpt = catList.find((o) => o.name.toLowerCase() === category.toLowerCase());
  const { icon: CatIcon, color: catColor } = entryCatStyle(kind, category, catOpt?.icon);

  const paymentExtras = useMemo(() => {
    const recent = [...tables.expenses]
      .sort((a, b) => (Number(b.ts) || 0) - (Number(a.ts) || 0))
      .map((e) => e.paymentMethod)
      .concat((tables.incomes ?? []).map((i) => i.paymentMethod));
    return extraPayments(prefs, uniqueNames(recent).slice(0, 6), payment);
  }, [tables.expenses, tables.incomes, prefs, payment]);
  const accounts = accountOptions(prefs, usedAccounts, account);
  const linkedMeals = expense?.id ? tables.meals.filter((m) => m.expenseId === expense.id) : [];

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

  function save() {
    if (sen <= 0) return;
    const ts = fromFormFields(date || start.date, time || '12:00', TZ);
    if (ts == null) return toast('Pick a valid date');
    const ownerId = init.memberId || memberId;
    if (kind === 'expense') {
      const id = expense?.id ?? newId();
      const cat = expenseCat.trim() || 'Other';
      const row = {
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
      };
      const alert = checkBudget({ removeId: id, add: { id, ts, amountSen: sen, category: cat, scope, memberId: ownerId } });
      commitWithUndo([{ t: 'upsert', table: 'expenses', row }], withAlert(isNew ? `Added ${formatRM(sen)}` : 'Spend updated', alert));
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
    onClose();
  }

  const title = `${isNew ? 'Add' : 'Edit'} ${kind}`;
  const scopeOptions: { value: SpendScope; label: string }[] =
    kind === 'expense'
      ? [
          { value: 'personal', label: 'Just me' },
          { value: 'household', label: 'Household' },
        ]
      : [
          { value: 'personal', label: 'Mine' },
          { value: 'household', label: 'Household' },
        ];
  const rowCls = 'flex min-h-[52px] items-center gap-3 px-4';
  const fieldCls = 'h-11 min-w-0 flex-1 bg-transparent text-base text-ink outline-none placeholder:text-ink-3';
  const roundBtn = 'flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bg text-ink-2 active:scale-95 disabled:opacity-30';

  return (
    <Sheet
      open
      onClose={onClose}
      title={title}
      header={
        <div className="grid grid-cols-[1fr_auto_1fr] items-center px-4 pb-2 pt-2">
          <button type="button" onClick={onClose} className="justify-self-start px-1 py-2 text-[17px] text-ink-2">
            Cancel
          </button>
          <h3 className="text-[17px] font-semibold first-letter:uppercase">{title}</h3>
          <button type="button" onClick={save} disabled={sen <= 0} className="justify-self-end px-1 py-2 text-[17px] font-semibold text-accent disabled:opacity-35">
            Save
          </button>
        </div>
      }
    >
      {isNew && (
        <div className="flex rounded-xl bg-muted p-1" role="radiogroup" aria-label="Type">
          {(onBill ? (['expense', 'income', 'bill'] as const) : (['expense', 'income'] as const)).map((k) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={kind === k}
              onClick={() => {
                if (k === 'bill') {
                  onClose();
                  onBill?.();
                } else setKind(k);
              }}
              className={cx(
                'h-9 flex-1 rounded-lg text-[15px] font-semibold capitalize transition-[background-color,color,box-shadow]',
                kind === k ? cx('bg-surface shadow-sm', k === 'expense' ? 'text-danger' : 'text-ok') : 'text-ink-3',
              )}
            >
              {k}
            </button>
          ))}
        </div>
      )}

      {/* Amount */}
      <div className="flex flex-col items-center pb-1 pt-6">
        <div className="flex w-full items-center justify-center gap-2">
          <span className="w-10 shrink-0" aria-hidden="true" />
          <div className="flex min-w-0 items-baseline justify-center gap-1.5" onClick={() => !calc && amountRef.current?.focus()}>
            <span className="text-[26px] font-semibold text-ink-3">RM</span>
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
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              style={{ width: `${Math.max(4, amount.length || 4) + 0.5}ch` }}
              className={cx(
                'min-w-0 max-w-[70vw] bg-transparent text-left font-semibold tabular-nums tracking-tight outline-none placeholder:text-ink-3',
                amount.length > 10 ? '!text-[30px]' : '!text-[44px]',
                kind === 'expense' ? 'text-ink' : 'text-ok',
              )}
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (calc) setAmount(amountText(amountValue(amount)));
              setCalc((v) => !v);
              amountRef.current?.blur();
            }}
            aria-label={calc ? 'Close calculator' : 'Open calculator'}
            aria-pressed={calc}
            className={cx('flex h-10 w-10 shrink-0 items-center justify-center rounded-full active:scale-95', calc ? 'bg-accent text-accent-ink' : 'bg-muted text-ink-2')}
          >
            <Calculator size={19} />
          </button>
        </div>
        {calc && <p className="mt-1 h-5 text-[14px] tabular-nums text-ink-3">{sum ? `= ${formatRM(sen)}` : ''}</p>}
        {isNew && kind === 'expense' && onScan && !calc && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onScan();
            }}
            className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-full bg-muted px-3 text-[14px] font-medium text-ink-2 active:scale-95"
          >
            <ReceiptText size={15} aria-hidden="true" />
            Scan receipt
          </button>
        )}
      </div>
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
                  'flex h-12 items-center justify-center rounded-xl text-[20px] font-medium tabular-nums active:scale-95',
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
      <button type="button" onClick={() => setPicker(true)} className={cx(rowCls, 'w-full rounded-2xl bg-muted text-left active:opacity-80')}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] text-white" style={{ background: catColor }}>
          <CatIcon size={18} aria-hidden="true" />
        </span>
        <span className="text-[16px] text-ink-2">Category</span>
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

      <SectionLabel>Account</SectionLabel>
      <AccountChips
        value={account}
        accounts={accounts}
        onChange={setAccount}
        onAdd={(n) => savePrefs(saveName(prefs, 'accounts', n))}
        onRename={(from, to) => savePrefs(renameName(prefs, 'accounts', from, to))}
        onRemove={(n) => savePrefs(removeName(prefs, 'accounts', n))}
      />

      <SectionLabel>Details</SectionLabel>
      <div className="divide-y divide-line rounded-2xl bg-muted">
        <div>
          <button type="button" onClick={() => setWheel((v) => !v)} aria-expanded={wheel} className={cx(rowCls, 'w-full text-left')}>
            <CalendarDays size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
            <span className="flex-1 text-base text-ink-2">Date &amp; time</span>
            <span className={cx('rounded-lg px-2.5 py-1 text-base tabular-nums', wheel ? 'bg-accent-soft text-accent' : 'bg-bg text-ink')}>
              {dayLabel(date, today)}, {time12(time)}
            </span>
          </button>
          {wheel && (
            <DateTimeWheel
              date={date}
              time={time}
              max={today}
              onChange={(d, t) => {
                setDate(d > today ? today : d);
                setTime(t);
              }}
            />
          )}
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
          <label className={rowCls}>
            <Store size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
            <input value={merchant} onChange={(e) => setMerchant(e.target.value)} placeholder="Shop" aria-label="Shop" autoComplete="off" list="money-entry-stores" className={fieldCls} />
            <datalist id="money-entry-stores">
              {stores.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
        )}
        <div className={rowCls}>
          <Users size={19} className="shrink-0 text-ink-3" aria-hidden="true" />
          <span className="flex-1 text-base text-ink-2">{kind === 'expense' ? 'For' : 'Whose'}</span>
          <div className="flex rounded-lg bg-bg p-0.5" role="radiogroup" aria-label={kind === 'expense' ? 'Who is it for?' : 'Whose income?'}>
            {scopeOptions.map((o) => (
              <button
                key={o.value}
                type="button"
                role="radio"
                aria-checked={scope === o.value}
                onClick={() => setScope(o.value)}
                className={cx('h-8 rounded-md px-3 text-[14px] font-medium', scope === o.value ? 'bg-surface text-ink shadow-sm' : 'text-ink-3')}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>
      </div>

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
        <button type="button" onClick={() => setNoteOpen(true)} className="mt-3 inline-flex h-10 items-center gap-1.5 rounded-full px-1 text-[15px] font-medium text-accent active:opacity-70">
          <Plus size={17} aria-hidden="true" />
          Add note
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
            className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-muted text-[16px] font-medium text-danger active:opacity-80"
          >
            <Trash2 size={17} aria-hidden="true" />
            Delete {kind}
          </button>
        ))}
      <div className="h-2" />

      <CategoryPicker
        open={picker}
        kind={kind}
        value={category}
        options={catList}
        prefs={prefs}
        onSavePrefs={(next) => {
          savePrefs(next);
          // The picked category was removed: fall back to the first one left.
          const hidden = (kind === 'expense' ? next.hiddenExpenseCats : next.hiddenIncomeCats) ?? [];
          if (hidden.some((h) => h.toLowerCase() === category.toLowerCase())) {
            const left = catOptions(kind === 'expense' ? orderedCats : INCOME_SOURCES, next, kind);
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
          hint="Drag to set the order of the payment chips."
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

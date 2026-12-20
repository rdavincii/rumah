import { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, Check, Loader2, Receipt as ReceiptIcon, RotateCcw } from 'lucide-react';
import { appStore, commit, useApp, useMe } from '@/app/state';
import { sheetsRef } from '@/app/sheets';
import { AI_SETUP_HINT, api, friendlyAiError, isRetryableAiError } from '@/lib/api';
import { isoDate } from '@/lib/dates';
import { rm } from '@/lib/format';
import { dismissJob, startJob, useJob } from '@/lib/jobs';
import { newId, round } from '@/lib/ops';
import { prepareImage } from '@/lib/photos';
import { classifyReceiptLine, isFeeLine, matchItem, planReceiptSave, type LineKind, type ParsedReceipt } from '@/lib/receipt';
import { EXPENSE_CATEGORIES, type SpendScope } from '@/lib/food/types';
import { isEatenFood } from '@/lib/food/fromReceipt';
import { TZ, toRef } from '@/pages/food/useFood';
import { Toggle } from '@/pages/food/ReviewSheet';
import { Badge, Button, DateInput, Field, Input, NumberInput, Segmented, Select, Sheet, cx } from './ui';
import { StoreInput } from './BuySheet';
import { PaymentMethodInput } from './PaymentInput';
import { toast } from './toast';

export { prepareImage };

interface Line {
  key: string;
  name: string;
  qty: number;
  unitPrice: number;
  /** item id, '__new' to create an item, or '__skip' for spending only. */
  target: string;
  /** Stock (item + grocery purchase) or not stock (a spend, e.g. takeaway). */
  kind: LineKind;
  scope: SpendScope;
  expenseCategory: string;
  /** Not-stock food: also log a meal. */
  ate: boolean;
  food: boolean;
  /** Matched an inventory item when the receipt was read. */
  matched: boolean;
  /** Category from the receipt reader (used for a new item). */
  category?: string;
}

/** Not one of your inventory items: offered as a new item (\"Add to inventory\"). */
function isNewLine(l: Line): boolean {
  return l.kind === 'notStock' ? !l.matched : l.target === '__new' || l.target === '__skip';
}

export function ReceiptSheet({ onClose, parsed }: { onClose: () => void; parsed?: ParsedReceipt }) {
  const { tables, config } = useApp();
  const me = useMe();
  const fileRef = useRef<HTMLInputElement>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob(jobId);
  const busy = job?.status === 'running';
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [retryable, setRetryable] = useState(false);
  const lastImg = useRef<{ data: string; mime: string } | null>(null);
  const [lines, setLines] = useState<Line[] | null>(null);
  const [store, setStore] = useState('');
  const [paidWith, setPaidWith] = useState('');
  const [date, setDate] = useState(isoDate());
  const [printedTotal, setPrintedTotal] = useState<number | undefined>();

  const activeItems = useMemo(() => tables.items.filter((i) => !i.archived).sort((a, b) => a.name.localeCompare(b.name)), [tables.items]);
  const canParse = config.mode === 'sheets' && !!config.url;

  const read = (img: { data: string; mime: string }) => {
    setError(null);
    setRetryable(false);
    lastImg.current = img;
    const cfg = { url: config.url, passcode: config.passcode };
    setJobId(
      startJob<ParsedReceipt>({
        label: 'Reading receipt',
        work: async () => (await api.parseReceipt(cfg, img.data, img.mime)).receipt,
        doneLabel: (r) => `Receipt ready: ${r.items?.length ?? 0} items${r.store ? ` from ${r.store}` : ''}`,
        // Only used if this sheet was closed while the AI was reading.
        review: (r) => sheetsRef.current?.openReceipt({ parsed: r }),
      }),
    );
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setRetryable(false);
    try {
      // Receipts are long and narrow: a little more resolution keeps small print readable (still capped at ~400 KB).
      read(await prepareImage(file, 1400, 0.75));
    } catch (e) {
      setError((e as Error).message || 'Could not read the photo.');
    }
  };

  // Sheet still open when the job finishes: show the result here.
  useEffect(() => {
    if (!job || !jobId) return;
    if (job.status === 'done') {
      applyParsed(job.result as ParsedReceipt);
      dismissJob(jobId);
      setJobId(null);
    } else if (job.status === 'error') {
      setError(friendlyAiError(job.error, 'Could not read the receipt.'));
      setRetryable(isRetryableAiError(job.error) && !!lastImg.current);
      dismissJob(jobId);
      setJobId(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job?.status]);

  useEffect(() => {
    if (!busy || !job) return;
    const t = setInterval(() => setElapsed(Math.round((Date.now() - job.startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [busy, job]);

  const applyParsed = (r: ParsedReceipt) => {
    setStore(r.store ?? '');
    if (r.date && /^\d{4}-\d{2}-\d{2}$/.test(r.date)) setDate(r.date);
    setPrintedTotal(r.total);
    setLines(
      (r.items ?? []).map((l) => {
        const m = matchItem(l.name, activeItems);
        const qty = l.qty > 0 ? l.qty : 1;
        const c = classifyReceiptLine(l.name, l.category);
        // Fees, tax and bags stay a groceries spend; other new groceries are added to inventory.
        const fee = !m && isFeeLine(l.name);
        return {
          key: newId(),
          name: l.name,
          qty,
          unitPrice: l.unitPrice > 0 ? l.unitPrice : round(l.total / qty, 2),
          target: m ? m.item.id : fee ? '__skip' : '__new',
          // A line that matches something you keep in stock stays stock.
          kind: m ? 'stock' : c.kind,
          scope: 'personal',
          expenseCategory: c.expenseCategory === 'Groceries' ? 'Food & Drinks' : c.expenseCategory,
          // Food you'd eat yourself (not groceries) is logged as a meal unless switched off.
          ate: !m && c.kind === 'notStock' && isEatenFood(l.name, l.category),
          food: c.food,
          matched: !!m,
          category: l.category,
        };
      }),
    );
  };

  // Opened from the job tray with a finished result.
  useEffect(() => {
    if (parsed) applyParsed(parsed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const update = (key: string, patch: Partial<Line>) =>
    setLines((ls) => ls?.map((l) => (l.key === key ? { ...l, ...patch } : l)) ?? null);

  const total = round((lines ?? []).reduce((s, l) => s + l.qty * l.unitPrice, 0), 2);

  const save = () => {
    if (!lines?.length) return;
    const st = appStore.getState().tables;
    const foods = st.foods.filter((f) => !f.memberId || f.memberId === me?.id).map(toRef);
    const plan = planReceiptSave({
      lines: lines.map((l) => ({ ...l, ate: l.kind === 'notStock' && l.ate })),
      store,
      date,
      memberId: me?.id,
      items: st.items,
      shopping: st.shopping,
      foods,
      tz: TZ,
      paymentMethod: paidWith || undefined,
    });
    commit(plan.ops);
    const spends = lines.filter((l) => l.kind === 'notStock').length;
    const extra = [plan.added ? `${plan.added} new` : '', spends ? `${spends} as spends` : '', plan.meals ? `${plan.meals} meal${plan.meals > 1 ? 's' : ''} logged` : '']
      .filter(Boolean)
      .join(', ');
    toast(`Saved receipt: ${lines.length} item${lines.length === 1 ? '' : 's'}, ${rm(total)}${extra ? ` (${extra})` : ''}`);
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
            Save <span className="tabular-nums">{lines.length}</span> item{lines.length === 1 ? '' : 's'} · <span className="tabular-nums">{rm(total)}</span>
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
        onChange={(e) => {
          void onFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {!lines && (
        <div className="py-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-accent-soft text-accent">
            <ReceiptIcon size={26} />
          </div>
          {!canParse ? (
            <p className="mx-auto max-w-xs text-sm text-ink-2">
              Receipt reading runs through your Google Sheet’s Apps Script. Connect a Sheet in Settings, then {AI_SETUP_HINT.charAt(0).toLowerCase() + AI_SETUP_HINT.slice(1)}
            </p>
          ) : (
            <>
              <p className="mx-auto max-w-xs text-sm text-ink-2">
                Lay the receipt flat in good light and fit the whole receipt in the photo.
              </p>
              {config.hasGemini === false && (
                <p className="mx-auto mt-2 max-w-xs text-xs text-warn">
                  AI scanning is off. {AI_SETUP_HINT}
                </p>
              )}
              <Button variant="primary" size="lg" className="mt-5 w-full" disabled={busy} onClick={() => fileRef.current?.click()}>
                {busy ? <Loader2 size={18} className="animate-spin" /> : <Camera size={18} />}
                <span className="tabular-nums">{busy ? `Reading receipt… ${elapsed} s` : 'Take or choose photo'}</span>
              </Button>
              {busy && (
                <>
                  <p className="mx-auto mt-3 max-w-xs text-xs text-ink-3" role="status">
                    You can close this and keep using Rumah. A <b>Review</b> button appears at the bottom when it’s ready.
                  </p>
                  <Button variant="ghost" size="sm" className="mt-2" onClick={onClose}>
                    Continue in background
                  </Button>
                </>
              )}
            </>
          )}
          {error && <p className="mt-3 text-sm text-danger" role="alert">{error}</p>}
          {error && retryable && !busy && lastImg.current && (
            <Button variant="soft" size="md" className="mt-3" onClick={() => lastImg.current && read(lastImg.current)}>
              <RotateCcw size={16} /> Try again
            </Button>
          )}
        </div>
      )}

      {lines && (
        <>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Store">
              <StoreInput value={store} onChange={setStore} />
            </Field>
            <Field label="Date">
              <DateInput value={date} onChange={setDate} clearable={false} max={isoDate()} aria-label="Receipt date" />
            </Field>
          </div>
          <Field label="Paid with (optional)">
            <PaymentMethodInput value={paidWith} onChange={setPaidWith} />
          </Field>
          {printedTotal != null && Math.abs(printedTotal - total) > 0.05 && (
            <p className="mb-3 rounded-xl bg-warn-soft px-3 py-2 text-xs text-warn tabular-nums" role="alert">
              The receipt total is {rm(printedTotal)} but the lines add up to {rm(total)}. Check the prices below.
            </p>
          )}
          <div className="space-y-2.5">
            {lines.map((l) => (
              <div key={l.key} className="rounded-2xl bg-muted p-3">
                <div className="mb-2 flex items-center gap-2">
                  <Input
                    value={l.name}
                    onChange={(e) => update(l.key, { name: e.target.value })}
                    aria-label="Item name"
                    autoComplete="off"
                    className="h-9 min-w-0 flex-1 text-sm"
                  />
                  {isNewLine(l) && <Badge>New</Badge>}
                </div>
                <div className="mb-2 grid grid-cols-[1fr_1fr_auto] items-center gap-2">
                  <NumberInput value={l.qty} onChange={(n) => update(l.key, { qty: n ?? 0 })} aria-label={`Quantity of ${l.name}`} className="h-9 text-sm" />
                  <NumberInput value={l.unitPrice} onChange={(n) => update(l.key, { unitPrice: n ?? 0 })} money aria-label={`Unit price of ${l.name} (RM)`} className="h-9 text-sm" />
                  <span className="min-w-20 shrink-0 whitespace-nowrap text-right text-sm font-medium tabular-nums">{rm(l.qty * l.unitPrice)}</span>
                </div>
                <div className="mb-2">
                  <Segmented
                    aria-label={`Type of ${l.name}`}
                    value={l.kind}
                    onChange={(kind) => update(l.key, { kind })}
                    options={[
                      { value: 'stock', label: 'Stock' },
                      { value: 'notStock', label: 'Not stock' },
                    ]}
                  />
                </div>
                {isNewLine(l) && (
                  <AddToInventory
                    name={l.name}
                    on={l.kind === 'stock' && l.target === '__new'}
                    onToggle={(on) => update(l.key, on ? { kind: 'stock', target: '__new' } : { target: '__skip' })}
                  />
                )}
                {l.kind === 'stock' ? (
                  <Select aria-label={`Match for ${l.name}`} value={l.target} onChange={(e) => update(l.key, { target: e.target.value })} className="h-9 text-sm">
                    <option value="__new">+ Add as new item</option>
                    <option value="__skip">Groceries spend only (don’t track stock)</option>
                    <optgroup label="Match to existing item">
                      {activeItems.map((i) => (
                        <option key={i.id} value={i.id}>
                          {i.name}
                        </option>
                      ))}
                    </optgroup>
                  </Select>
                ) : (
                  <>
                    <div className="grid gap-2">
                      <Select
                        aria-label="Category"
                        value={l.expenseCategory}
                        onChange={(e) => update(l.key, { expenseCategory: e.target.value })}
                        className="h-9 text-sm"
                      >
                        {EXPENSE_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </Select>
                      <Segmented
                        aria-label={`Who ${l.name} is for`}
                        value={l.scope}
                        onChange={(scope) => update(l.key, { scope })}
                        options={[
                          { value: 'personal', label: 'Mine' },
                          { value: 'household', label: 'Household' },
                        ]}
                      />
                    </div>
                    {(l.food || l.expenseCategory === 'Food & Drinks') && me && (
                      <Toggle label="Log as meal" on={l.ate} onToggle={(ate) => update(l.key, { ate })} />
                    )}
                    <p className="mt-1 text-xs text-ink-3">Saved as a spend, not added to stock.</p>
                  </>
                )}
              </div>
            ))}
          </div>
          <Button variant="ghost" size="sm" className="mt-3" onClick={() => confirm('Retake the photo? The lines you reviewed will be lost.') && setLines(null)}>
            Retake photo
          </Button>
        </>
      )}
    </Sheet>
  );
}

/** Round iOS-style check: "Add to inventory" for a line that isn't one of your items yet. */
function AddToInventory({ name, on, onToggle }: { name: string; on: boolean; onToggle: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-label={`Add ${name} to inventory`}
      onClick={() => onToggle(!on)}
      className="-mx-1 mb-1 flex min-h-11 w-[calc(100%+0.5rem)] items-center gap-2.5 px-1 text-left text-[15px] active:opacity-60"
    >
      <span
        aria-hidden="true"
        className={cx(
          'flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full border-[1.5px]',
          on ? 'border-accent bg-accent text-white' : 'border-ink-3',
        )}
      >
        {on && <Check size={14} strokeWidth={3} />}
      </span>
      <span className="min-w-0 flex-1">Add to inventory</span>
      {on && <span className="shrink-0 text-[13px] text-ink-3">Fill in details later</span>}
    </button>
  );
}

// Bank statement & transaction document/screenshot review sheet.
// Accepts PDF bank statements, screenshots/photos, or CSV files, parses 130.45- as Expense
// and 20.00+ as Income, flags already-logged rows to prevent duplicates, and lets you edit before saving.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileText, Image as ImageIcon, Loader2, RotateCcw } from 'lucide-react';
import { remoteConfig, useApp, useMe } from '@/app/state';
import { PhotoScanStage, useAnimeCountUp, useStaggerScanItems } from '@/components/ScanAnimation';
import { commitWithUndo, toast } from '@/components/toast';
import { Badge, Button, DateInput, Input, Segmented, Select, Sheet, cx } from '@/components/ui';
import { AI_SETUP_HINT, api, friendlyAiError } from '@/lib/api';
import { useExpenseCategories } from '@/lib/categoryOrder';
import { formatDate, isoDate } from '@/lib/dates';
import { formatRM, parseToSen, senToInput } from '@/lib/food/money';
import type { SpendScope } from '@/lib/food/types';
import { prepareImage } from '@/lib/photos';
import { settlePriceText } from '@/lib/price';
import {
  STATEMENT_PROMPT,
  STATEMENT_SCHEMA,
  buildStatementDrafts,
  parseStatementCsv,
  statementSaveOps,
  type ParsedStatementTx,
  type StatementDraftRow,
} from '@/lib/statement';
import { useMoneyPrefs } from '@/pages/money/prefs';
import { TZ } from '@/pages/money/shared';
import { titleCaseWords } from '@/pages/money/rows';

async function fileToBase64(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  }
  return btoa(binary);
}

export function StatementReview({ initialFile, onClose }: { initialFile?: File; onClose: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const memberId = me?.id ?? 'default';
  const [prefs] = useMoneyPrefs(memberId);
  const categories = useExpenseCategories().list;
  const cfg = remoteConfig();

  const [phase, setPhase] = useState<'pick' | 'reading' | 'review' | 'error'>(initialFile ? 'reading' : 'pick');
  const [fileName, setFileName] = useState('');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [rows, setRows] = useState<StatementDraftRow[]>([]);
  const [scope, setScope] = useState<SpendScope>('personal');
  const [error, setError] = useState('');

  const docRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  useStaggerScanItems(listRef, phase === 'review');

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    setError('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl(file.type.startsWith('image/') ? URL.createObjectURL(file) : null);

    // 1. Plain CSV / text file
    if (file.name.toLowerCase().endsWith('.csv') || file.type === 'text/csv' || file.type === 'text/plain') {
      const text = await file.text();
      const parsed = parseStatementCsv(text);
      if (parsed.length > 0) {
        setRows(buildStatementDrafts(parsed, tables.expenses, tables.incomes, prefs.defaultPayment ?? 'Bank', isoDate(), TZ));
        setPhase('review');
        return;
      }
    }

    if (!cfg) {
      setError(`Statement reading needs a connected Google Sheet. ${AI_SETUP_HINT}`);
      setPhase('error');
      return;
    }

    setPhase('reading');
    try {
      let dataBase64: string;
      let mime: string;
      if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
        if (file.size > 6 * 1024 * 1024) {
          throw new Error('This PDF is larger than 6 MB. Try exporting fewer pages or taking a screenshot.');
        }
        dataBase64 = await fileToBase64(file);
        mime = 'application/pdf';
      } else {
        const img = await prepareImage(file, 1600, 0.82);
        dataBase64 = img.data;
        mime = img.mime;
      }

      const res = await api.ai<{ bankOrWallet?: string; transactions?: ParsedStatementTx[] }>(cfg, {
        prompt: STATEMENT_PROMPT,
        schema: STATEMENT_SCHEMA,
        image: dataBase64,
        mimeType: mime,
        level: 'low',
      });
      const txs = res?.transactions ?? [];
      if (!txs.length) {
        setError('No transactions were found in that file. Try a clearer screenshot or statement page.');
        setPhase('error');
        return;
      }
      const bank = res?.bankOrWallet?.trim() || prefs.defaultPayment || 'Bank';
      const built = buildStatementDrafts(
        txs.map((t: ParsedStatementTx) => ({
          ...t,
          description: titleCaseWords(t.description || 'Transaction'),
          paymentMethod: t.paymentMethod || bank,
        })),
        tables.expenses,
        tables.incomes,
        bank,
        isoDate(),
        TZ,
      );
      setRows(built);
      setPhase('review');
    } catch (e) {
      setError(friendlyAiError((e as Error)?.message, 'Could not read that statement.'));
      setPhase('error');
    }
  };

  const startedRef = useRef<File | null>(null);
  useEffect(() => {
    if (!initialFile || startedRef.current === initialFile) return;
    startedRef.current = initialFile;
    void handleFile(initialFile);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialFile]);

  const summary = useMemo(() => statementSaveOps(rows, { memberId, scope }), [rows, memberId, scope]);
  const dupCount = rows.filter((r) => r.duplicateOf).length;
  const animExpSen = useAnimeCountUp(summary.totalExpenseSen, phase === 'review');
  const animIncSen = useAnimeCountUp(summary.totalIncomeSen, phase === 'review');

  const updateRow = (key: string, patch: Partial<StatementDraftRow>) => {
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  };

  const save = () => {
    if (!summary.ops.length) {
      toast('Tick at least one transaction to save');
      return;
    }
    const parts: string[] = [];
    if (summary.expenseCount) parts.push(`${summary.expenseCount} spend${summary.expenseCount === 1 ? '' : 's'} (${formatRM(summary.totalExpenseSen)})`);
    if (summary.incomeCount) parts.push(`${summary.incomeCount} income${summary.incomeCount === 1 ? '' : 's'} (+${formatRM(summary.totalIncomeSen)})`);
    commitWithUndo(summary.ops, `Imported ${parts.join(' and ')}`);
    onClose();
  };

  return (
    <Sheet
      open
      onClose={onClose}
      title="Import statement"
      tall={phase === 'review'}
      footer={
        phase === 'review' ? (
          <Button variant="primary" size="lg" className="w-full" disabled={summary.ops.length === 0} onClick={save}>
            Save {summary.expenseCount + summary.incomeCount} transaction{summary.expenseCount + summary.incomeCount === 1 ? '' : 's'}
          </Button>
        ) : undefined
      }
    >
      <input
        ref={docRef}
        type="file"
        accept="application/pdf,.pdf,.csv,text/csv,image/*"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={imgRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {phase === 'pick' && (
        <div className="space-y-4 py-2">
          <p className="text-sm text-ink-2">
            Upload a bank statement PDF, CSV, or screenshot (e.g. Maybank MAE, CIMB, Touch ’n Go). Amounts ending with{' '}
            <span className="font-medium text-ink tabular-nums">130.45-</span> count as expenses and{' '}
            <span className="font-medium text-ok tabular-nums">20.00+</span> as income. Transactions already in your log are skipped automatically.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="primary" size="lg" onClick={() => docRef.current?.click()}>
              <FileText size={18} /> PDF or file
            </Button>
            <Button variant="soft" size="lg" onClick={() => imgRef.current?.click()}>
              <ImageIcon size={18} /> Screenshot
            </Button>
          </div>
        </div>
      )}

      {phase === 'reading' && (
        <div className="mt-2 overflow-hidden rounded-2xl bg-muted">
          {previewUrl ? (
            <PhotoScanStage photoUrl={previewUrl} alt="Statement being read" label={`Reading ${fileName || 'statement'}…`} heightClass="h-64" />
          ) : (
            <div className="flex h-48 flex-col items-center justify-center gap-3 p-6 text-center">
              <Loader2 size={26} className="animate-spin text-accent" />
              <p className="text-[15px] font-medium text-ink">Reading {fileName || 'statement'}…</p>
              <p className="text-xs text-ink-3">Checking amounts, +/- signs, and matching against your existing log.</p>
            </div>
          )}
        </div>
      )}

      {phase === 'error' && (
        <div className="space-y-3 rounded-2xl bg-muted p-4">
          <p className="text-[15px] font-medium text-ink">Couldn’t read statement</p>
          <p className="text-sm text-ink-3">{error}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => docRef.current?.click()}>
              <RotateCcw size={15} /> Pick another file
            </Button>
            <Button variant="soft" size="sm" onClick={() => imgRef.current?.click()}>
              <ImageIcon size={15} /> Pick screenshot
            </Button>
          </div>
        </div>
      )}

      {phase === 'review' && (
        <div ref={listRef} className="space-y-3 pb-2">
          <div className="grid grid-cols-2 gap-2" data-scan-item>
            <div className="rounded-2xl bg-muted p-3">
              <p className="text-xs text-ink-3">Expenses ({summary.expenseCount})</p>
              <p className="mt-0.5 font-rounded text-xl font-semibold tabular-nums text-ink">
                −{formatRM(Math.round(animExpSen))}
              </p>
            </div>
            <div className="rounded-2xl bg-muted p-3">
              <p className="text-xs text-ink-3">Income ({summary.incomeCount})</p>
              <p className="mt-0.5 font-rounded text-xl font-semibold tabular-nums text-ok">
                +{formatRM(Math.round(animIncSen))}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2" data-scan-item>
            <Segmented
              aria-label="Scope"
              value={scope}
              onChange={setScope}
              options={[
                { value: 'personal', label: 'My spend' },
                { value: 'household', label: 'Household' },
              ]}
            />
            <button
              type="button"
              onClick={() => setPhase('pick')}
              className="shrink-0 px-2 text-xs font-medium text-accent active:opacity-60"
            >
              Change file
            </button>
          </div>

          {dupCount > 0 && (
            <p className="rounded-xl bg-muted/70 px-3 py-2 text-xs text-ink-2" data-scan-item>
              <span className="font-semibold text-ink tabular-nums">{dupCount}</span> transaction{dupCount === 1 ? ' matches' : 's match'} your existing log and {dupCount === 1 ? 'is' : 'are'} unticked so nothing duplicates.
            </p>
          )}

          <div className="space-y-2">
            {rows.map((r) => (
              <StatementRowCard
                key={r.key}
                row={r}
                categories={categories}
                onChange={(patch) => updateRow(r.key, patch)}
              />
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function StatementRowCard({
  row,
  categories,
  onChange,
}: {
  row: StatementDraftRow;
  categories: string[];
  onChange: (patch: Partial<StatementDraftRow>) => void;
}) {
  const [amtText, setAmtText] = useState(() => senToInput(row.amountSen));
  const [expanded, setExpanded] = useState(false);

  return (
    <div data-scan-item className={cx('rounded-2xl bg-muted p-3 transition-opacity', !row.selected && 'opacity-60')}>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          role="checkbox"
          aria-checked={row.selected}
          aria-label={`Include ${row.description}`}
          onClick={() => onChange({ selected: !row.selected })}
          className={cx(
            'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors',
            row.selected ? 'border-accent bg-accent text-accent-ink' : 'border-ink-3/50 bg-surface text-transparent',
          )}
        >
          <Check size={14} strokeWidth={2.5} />
        </button>

        <button
          type="button"
          onClick={() => setExpanded((e) => !e)}
          className="min-w-0 flex-1 text-left"
        >
          <p className="truncate text-[15px] font-medium text-ink">{row.description}</p>
          <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-3 tabular-nums">
            <span>{formatDate(row.date)}</span>
            <span>·</span>
            <span>{row.category}</span>
            {row.paymentMethod && (
              <>
                <span>·</span>
                <span>{row.paymentMethod}</span>
              </>
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => {
            const nextKind = row.kind === 'expense' ? 'income' : 'expense';
            onChange({
              kind: nextKind,
              category: nextKind === 'income' ? 'Transfer' : 'Other',
            });
          }}
          aria-label={row.kind === 'expense' ? 'Expense (tap to switch to Income)' : 'Income (tap to switch to Expense)'}
          className={cx(
            'shrink-0 rounded-lg px-2 py-1 text-right text-sm font-semibold tabular-nums active:opacity-70',
            row.kind === 'income' ? 'bg-ok/15 text-ok' : 'bg-surface text-ink',
          )}
        >
          {row.kind === 'income' ? '+' : '−'}RM {amtText}
        </button>
      </div>

      {row.duplicateOf && (
        <div className="mt-2 flex items-center gap-1.5 pl-8">
          <Badge tone="warn">Already logged</Badge>
          <span className="truncate text-xs text-ink-3">
            Matches “{row.duplicateOf.item}” on {formatDate(row.duplicateOf.date)}
          </span>
        </div>
      )}

      {expanded && (
        <div className="mt-3 grid grid-cols-2 gap-2 border-t border-line pt-3">
          <div className="col-span-2">
            <Input
              value={row.description}
              onChange={(e) => onChange({ description: e.target.value })}
              placeholder="Description"
              aria-label="Description"
            />
          </div>
          <DateInput value={row.date} clearable={false} onChange={(d) => onChange({ date: d })} aria-label="Date" />
          <Input
            type="text"
            inputMode="decimal"
            value={amtText}
            onChange={(e) => {
              setAmtText(e.target.value);
              const sen = parseToSen(e.target.value);
              if (sen != null && sen > 0) onChange({ amountSen: sen });
            }}
            onBlur={() => setAmtText((t) => settlePriceText(t))}
            placeholder="0.00"
            aria-label="Amount (RM)"
            className="text-right tabular-nums"
          />
          {row.kind === 'expense' ? (
            <Select value={row.category} onChange={(e) => onChange({ category: e.target.value })} aria-label="Category">
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          ) : (
            <Select value={row.category} onChange={(e) => onChange({ category: e.target.value })} aria-label="Income type">
              {['Salary', 'Bonus', 'Transfer', 'Refund', 'Other'].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
          <Input
            value={row.paymentMethod}
            onChange={(e) => onChange({ paymentMethod: e.target.value })}
            placeholder="Payment method"
            aria-label="Payment method"
          />
        </div>
      )}
    </div>
  );
}

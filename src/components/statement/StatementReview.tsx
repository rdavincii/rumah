// Reads a bank statement (PDF, CSV or screenshots) and lets you check its lines before they go to Money.
// The statement is kept as soon as it is read, so closing this sheet, or the app, loses nothing: it waits
// under Money, Statements, and opens here again.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, FileText, Image as ImageIcon, LockKeyhole, RotateCcw, TriangleAlert } from 'lucide-react';
import { commit, useApp, useMe } from '@/app/state';
import { DotSpinner } from '@/components/Dots';
import { PhotoScanStage, useCountUp, useStaggerScanItems } from '@/components/ScanAnimation';
import { commitWithUndo, toast } from '@/components/toast';
import { Button, ChipStrip, Chip, ComboSelect, Field, Input, Segmented, Sheet, cx } from '@/components/ui';
import { formatRM } from '@/lib/food/money';
import type { SpendScope } from '@/lib/food/types';
import { newId } from '@/lib/ops';
import { LockedPdfError } from '@/lib/pdfText';
import { play } from '@/lib/sfx';
import { markKnown, moneyOps, sameAs, saveStatementOps, span, statementOp, statementsOf, type StatementInfo, type StatementRow } from '@/lib/statement';
import { STATEMENT_FILES, type StatementOpen } from '@/lib/statementFiles';
import { readError, readStatement, splitFiles } from '@/lib/statementRead';
import { dayHeading } from '@/pages/money/model';
import { useMoneyPrefs } from '@/pages/money/prefs';
import { TZ } from '@/pages/money/shared';
import { RowCard } from './RowCard';
import { accountFor, periodLabel, statementName, useStatementTools } from './tools';

type Phase = 'pick' | 'reading' | 'locked' | 'review' | 'error';
type Show = 'all' | 'check' | 'out' | 'in';

const needsLook = (r: StatementRow) => !!r.dup || !!r.off || !!r.own || !r.who;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function StatementReview({ files: given, id, onClose }: StatementOpen & { onClose: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const memberId = me?.id ?? 'default';
  const tools = useStatementTools(memberId);
  const [prefs] = useMoneyPrefs(memberId);

  // Going on with one that was read before: everything is there already.
  const [opened] = useState(() => (id ? statementsOf(tables, memberId).find((s) => s.id === id) : undefined));
  const [phase, setPhase] = useState<Phase>(opened ? 'review' : given?.length ? 'reading' : 'pick');
  const [step, setStep] = useState('Opening');
  const [files, setFiles] = useState<File[]>(given ?? []);
  const [picture, setPicture] = useState<string | null>(null);
  const [password, setPassword] = useState('');
  const [wrong, setWrong] = useState(false);
  const [error, setError] = useState('');

  const [info, setInfo] = useState<StatementInfo | null>(opened ?? null);
  const [rows, setRows] = useState<StatementRow[]>(() => (opened ? markKnown(opened.waiting, tools.known(opened.id), false).map((r) => ({ ...r, on: r.on && !r.dup })) : []));
  const [fresh] = useState(opened ? opened.fresh : true);
  const already = opened ? opened.spends.length + opened.incomes.length : 0;
  const [notes, setNotes] = useState<{ addsUp?: boolean; rough?: boolean; again?: boolean; more?: number }>({});
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const [show, setShow] = useState<Show>('all');
  const [scope, setScope] = useState<SpendScope>(opened?.spends[0]?.scope ?? opened?.incomes[0]?.scope ?? 'personal');
  const [account, setAccount] = useState(() => opened?.spends[0]?.account ?? opened?.incomes[0]?.account ?? accountFor(opened?.bank ?? '', tools.accounts));

  const docRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const job = useRef<AbortController | null>(null);
  useStaggerScanItems(listRef, phase === 'review');
  useEffect(() => {
    const image = files[0]?.type.startsWith('image/') ? files[0] : undefined;
    if (!image) return setPicture(null);
    const url = URL.createObjectURL(image);
    setPicture(url);
    return () => URL.revokeObjectURL(url);
  }, [files]);

  // Several PDFs at once are several statements: read one after the other, then the first is shown and the
  // rest wait under Money, To check.
  const queue = useRef<File[][]>([]);
  const done = useRef<{ info: StatementInfo; rows: StatementRow[]; notes: typeof notes }[]>([]);
  const [turn, setTurn] = useState({ n: 1, of: 1 });

  const showFirst = () => {
    const first = done.current[0]!;
    setInfo(first.info);
    setRows(first.rows);
    setNotes({ ...first.notes, more: done.current.length - 1 });
    setAccount(accountFor(first.info.bank, tools.accounts) || (prefs.defaultAccount ?? ''));
    setTouched(new Set());
    setPassword('');
    play('done');
    setPhase('review');
  };

  const next = async (pass?: string) => {
    job.current?.abort();
    const mine = new AbortController();
    job.current = mine;
    setPhase('reading');
    setError('');
    let typed = !!pass; // banks lock every statement with the same password, so it is tried on the next ones too
    while (queue.current.length) {
      const list = queue.current[0]!;
      setFiles(list);
      setTurn({ n: done.current.length + 1, of: done.current.length + queue.current.length });
      setStep('Opening');
      try {
        const got = await readStatement(list, tools.context(mine.signal, (t) => !mine.signal.aborted && setStep(t)), pass);
        if (mine.signal.aborted) return;
        const days = span(got.rows);
        const same = statementsOf(tables, memberId).filter((s) => s.from === days.from && s.to === days.to && s.count === got.rows.length && s.bank === got.bank);
        // Read twice before it was checked: the second reading takes the place of the first.
        const one: StatementInfo = { id: same.find((s) => s.fresh)?.id ?? newId(), bank: got.bank, file: got.file, ...days, memberId, ts: Date.now() };
        const marked = markKnown(got.rows, tools.known(), true);
        commit([statementOp(one, marked, marked.length, false, TZ)]);
        done.current.push({ info: one, rows: marked, notes: { addsUp: got.addsUp, rough: got.rough, again: same.some((s) => !s.fresh) } });
        queue.current.shift();
        typed = false;
      } catch (e) {
        if (mine.signal.aborted) return;
        if (e instanceof LockedPdfError) {
          setWrong(e.wrong && typed);
          setPassword('');
          setPhase('locked');
          return;
        }
        setError(readError(e));
        setPhase('error');
        return;
      }
    }
    if (done.current.length) showFirst();
    else setPhase('pick');
  };
  const read = (list: readonly File[]) => {
    queue.current = splitFiles(list);
    done.current = [];
    void next();
  };
  /** Leaves out a file that cannot be read, so the others still can. */
  const skip = () => {
    queue.current.shift();
    void next();
  };

  useEffect(() => {
    if (given?.length) read(given);
    return () => job.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- Changes are kept with the statement when the sheet closes, or when the app goes to the background.
  const dirty = useRef(false);
  const latest = useRef({ info, rows, account });
  latest.current = { info, rows, account };
  const keep = useCallback(() => {
    const now = latest.current;
    if (!dirty.current || !now.info) return;
    dirty.current = false;
    commit([statementOp(now.info, now.rows, already + now.rows.length, !fresh, TZ)]);
  }, [already, fresh]);
  useEffect(() => {
    const hide = () => document.visibilityState === 'hidden' && keep();
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, [keep]);

  const change = useCallback((key: string, patch: Partial<StatementRow>) => {
    dirty.current = true;
    if ('who' in patch || 'what' in patch || 'category' in patch) setTouched((t) => (t.has(key) ? t : new Set(t).add(key)));
    setRows((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));
  }, []);
  const spread = useCallback((from: StatementRow) => {
    dirty.current = true;
    const keys = new Set(sameAs(latest.current.rows, from).map((r) => r.key));
    setRows((all) => all.map((r) => (keys.has(r.key) ? { ...r, who: from.who, what: from.what, category: from.category } : r)));
    toast(`Changed ${count(keys.size, 'more line', 'more lines')}`);
  }, []);

  const sums = useMemo(() => moneyOps(rows, { statementId: '', memberId, scope, account, tz: TZ }), [rows, memberId, scope, account]);
  const ticked = sums.spends + sums.incomes;
  const outSen = useCountUp(sums.outSen, phase === 'review');
  const inSen = useCountUp(sums.inSen, phase === 'review');
  const totals = useMemo(() => ({ check: rows.filter(needsLook).length, out: rows.filter((r) => r.kind === 'expense').length, in: rows.filter((r) => r.kind === 'income').length }), [rows]);
  const dups = rows.filter((r) => r.dup).length;
  const own = rows.filter((r) => r.own && !r.dup).length;
  const off = rows.filter((r) => r.off).length;
  const shown = useMemo(() => rows.filter((r) => (show === 'check' ? needsLook(r) : show === 'out' ? r.kind === 'expense' : show === 'in' ? r.kind === 'income' : true)), [rows, show]);
  /** Six figures would wrap on a phone. */
  const sumSize = Math.max(sums.outSen, sums.inSen) >= 10_000_000 ? 'text-base' : 'text-xl';
  const allOn = shown.length > 0 && shown.every((r) => r.on);

  /** The same statement again with nothing left to add: no second copy of it. */
  const nothingNew = !!notes.again && !ticked;
  const dropIt = () => {
    if (info) commit([{ t: 'delete', table: 'receipts', id: info.id }]);
    dirty.current = false;
    toast('Nothing new on it, so it was not kept');
    onClose();
  };

  const close = () => {
    if (phase === 'review' && nothingNew) return dropIt();
    if (phase === 'review') {
      keep();
      if (fresh && info) toast('Kept in Money, under Bank statements');
    } else if (done.current.length) toast(`Kept ${count(done.current.length, 'statement')} in Money, under Bank statements`);
    onClose();
  };

  const save = () => {
    if (!info) return;
    const r = saveStatementOps(info, rows, already, { scope, account, tz: TZ });
    const parts = [r.spends ? `${count(r.spends, 'spend')} (${formatRM(r.outSen)})` : '', r.incomes ? `${count(r.incomes, 'income')} (+${formatRM(r.inSen)})` : ''].filter(Boolean);
    commitWithUndo(r.ops, parts.length ? `Added ${parts.join(' and ')}` : 'Statement kept, nothing added');
    dirty.current = false;
    onClose();
  };

  const pick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = [...(e.target.files ?? [])];
    e.target.value = '';
    if (list.length) read(list);
  };

  let day = '';
  return (
    <Sheet
      open
      onClose={close}
      title={phase === 'review' ? 'Check the statement' : 'Bank statement'}
      tall={phase === 'review'}
      closeLabel={fresh ? 'Later' : 'Close'}
      footer={
        phase === 'review' ? (
          <Button variant="primary" size="lg" className="w-full" onClick={nothingNew ? dropIt : save}>
            {ticked ? `Add ${ticked} to Money` : nothingNew ? 'Close, nothing to add' : 'Keep it, add nothing'}
          </Button>
        ) : undefined
      }
    >
      <input ref={docRef} type="file" accept={STATEMENT_FILES} multiple hidden onChange={pick} />
      <input ref={imgRef} type="file" accept="image/*" multiple hidden onChange={pick} />
      <datalist id="statement-stores">
        {tools.stores.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>

      {phase === 'pick' && (
        <div className="space-y-4 py-2">
          <p className="text-[15px] text-ink-2">Pick a statement from your bank or e-wallet. You check every line before anything is added, and lines already in Money are left out.</p>
          <Button variant="primary" size="lg" className="w-full" onClick={() => docRef.current?.click()}>
            <FileText size={18} aria-hidden="true" /> PDF or CSV
          </Button>
          <Button variant="soft" size="lg" className="w-full" onClick={() => imgRef.current?.click()}>
            <ImageIcon size={18} aria-hidden="true" /> Screenshots
          </Button>
          <p className="text-[13px] text-ink-3">For a long list, take several screenshots and pick them together.</p>
        </div>
      )}

      {phase === 'reading' &&
        (picture ? (
          <PhotoScanStage photoUrl={picture} alt="Statement being read" label={step} maxHeight={300} />
        ) : (
          <div className="flex h-48 flex-col items-center justify-center gap-3 p-6 text-center">
            <DotSpinner size={26} className="text-accent" />
            <p role="status" className="text-[15px] font-medium text-ink">
              {step}
            </p>
            <p className="max-w-full truncate text-[13px] text-ink-3">{[turn.of > 1 && `${turn.n} of ${turn.of}`, files[0]?.name].filter(Boolean).join(', ')}</p>
          </div>
        ))}

      {phase === 'locked' && (
        <form
          className="py-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (password) void next(password);
          }}
        >
          <p className="mb-4 flex items-start gap-3 text-[15px] text-ink-2">
            <LockKeyhole size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-ink-3" aria-hidden="true" />
            <span className="min-w-0 wrap-anywhere">{turn.of > 1 ? files[0]?.name : 'This PDF'} is locked by your bank. The email it came with says what the password is, often part of your IC number or birthday.</span>
          </p>
          <Field label="PDF password" hint={wrong ? undefined : 'Used on this device to open the file. It is not saved or sent.'}>
            <Input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="off" />
          </Field>
          {wrong && (
            <p role="alert" className="-mt-1 mb-3 px-1 text-[13px] text-danger">
              That password does not open it. Try again.
            </p>
          )}
          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!password}>
            Open the statement
          </Button>
        </form>
      )}

      {phase === 'error' && (
        <div className="space-y-4 py-2">
          <p role="alert" className="flex items-start gap-3 text-[15px] text-ink-2">
            <TriangleAlert size={20} strokeWidth={1.75} className="mt-0.5 shrink-0 text-warn" aria-hidden="true" />
            <span className="min-w-0 wrap-anywhere">
              {turn.of > 1 && `${files[0]?.name}: `}
              {error}
            </span>
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="primary" size="lg" onClick={() => void next()}>
              <RotateCcw size={16} aria-hidden="true" /> Try again
            </Button>
            {turn.of > 1 ? (
              <Button variant="soft" size="lg" onClick={skip}>
                Skip this one
              </Button>
            ) : (
              <Button variant="soft" size="lg" onClick={() => docRef.current?.click()}>
                Pick another
              </Button>
            )}
          </div>
        </div>
      )}

      {phase === 'review' && info && (
        <div ref={listRef} className="space-y-3 pb-2">
          <p className="text-[15px] text-ink-2" data-scan-item>
            <span className="font-medium text-ink">{statementName(info)}</span>
            {info.from && `, ${periodLabel(info.from, info.to)}`}
          </p>
          <div className="grid grid-cols-2 gap-2" data-scan-item>
            <div className="rounded-2xl bg-muted p-3">
              <p className="text-[13px] text-ink-3">{count(sums.spends, 'spend')}</p>
              <p className={cx('mt-0.5 font-rounded font-semibold leading-7 text-ink', sumSize)}>{formatRM(Math.round(outSen))}</p>
            </div>
            <div className="rounded-2xl bg-muted p-3">
              <p className="text-[13px] text-ink-3">{count(sums.incomes, 'income')}</p>
              <p className={cx('mt-0.5 font-rounded font-semibold leading-7 text-ok', sumSize)}>+{formatRM(Math.round(inSen))}</p>
            </div>
          </div>

          <ul className="space-y-1.5 px-1 text-[13px] text-ink-2" data-scan-item>
            {notes.addsUp && (
              <Note icon={<Check size={16} className="text-ok" aria-hidden="true" />}>All {rows.length} lines fit the bank’s own balance.</Note>
            )}
            {off > 0 && (
              <Note icon={<TriangleAlert size={16} className="text-warn" aria-hidden="true" />}>{off === 1 ? '1 line does' : `${off} lines do`} not fit the balance on the statement. Compare the amount with the paper.</Note>
            )}
            {dups > 0 && <Note>{dups === 1 ? '1 line is' : `${dups} lines are`} in Money already, so {dups === 1 ? 'it is' : 'they are'} not ticked.</Note>}
            {own > 0 && <Note>{own === 1 ? '1 line is' : `${own} lines are`} your own money moving, not a spend or income. Tick {own === 1 ? 'it' : 'them'} if that is wrong.</Note>}
            {!!notes.more && <Note>{notes.more === 1 ? '1 more statement waits' : `${notes.more} more statements wait`} in Money, under To check.</Note>}
            {notes.again && <Note>You scanned this statement before.</Note>}
            {notes.rough && <Note>The AI could not be reached, so the names are as the bank wrote them.</Note>}
          </ul>

          <div className="grid grid-cols-2 items-start gap-x-2.5" data-scan-item>
            <Field label="Whose money">
              <Segmented
                aria-label="Whose money"
                value={scope}
                onChange={setScope}
                options={[
                  { value: 'personal', label: 'Mine' },
                  { value: 'household', label: 'Household' },
                ]}
              />
            </Field>
            <Field label="Account">
              <ComboSelect value={account} onChange={setAccount} options={tools.accounts} emptyLabel="Not set" addLabel="+ Add account…" aria-label="Account" />
            </Field>
          </div>

          <div className="flex items-center gap-2" data-scan-item>
            <div className="min-w-0 flex-1 pr-4 md:pr-0">
              <ChipStrip aria-label="Which lines">
                {(
                  [
                    ['all', `All ${rows.length}`, rows.length],
                    ['check', `Look at ${totals.check}`, totals.check],
                    ['out', `Out ${totals.out}`, totals.out],
                    ['in', `In ${totals.in}`, totals.in],
                  ] as const
                ).map(
                  ([k, label, n]) =>
                    n > 0 && (
                      <Chip key={k} active={show === k} onClick={() => setShow(k)}>
                        {label}
                      </Chip>
                    ),
                )}
              </ChipStrip>
            </div>
            <button
              type="button"
              className="hit-44 shrink-0 px-1 text-[15px] font-medium text-accent"
              onClick={() => {
                dirty.current = true;
                const keys = new Set(shown.map((r) => r.key));
                setRows((all) => all.map((r) => (keys.has(r.key) ? { ...r, on: !allOn } : r)));
              }}
            >
              {allOn ? 'Untick all' : 'Tick all'}
            </button>
          </div>

          <div className="space-y-2">
            {shown.map((r, i) => {
              const head = r.date !== day;
              day = r.date;
              return (
                <div key={r.key} className="space-y-2">
                  {head && <p className="px-1 pt-2 text-[13px] font-medium text-ink-2">{dayHeading(r.date)}</p>}
                  <RowCard
                    row={r}
                    categories={tools.categories}
                    incomeTypes={tools.incomeTypes}
                    same={touched.has(r.key) ? sameAs(rows, r).filter((x) => x.who !== r.who || x.what !== r.what || x.category !== r.category).length : 0}
                    reveal={i < 10}
                    onChange={change}
                    onSame={spread}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Sheet>
  );
}

function Note({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-2">
      {icon && <span className="mt-px shrink-0">{icon}</span>}
      <span>{children}</span>
    </li>
  );
}

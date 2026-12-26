// Money > Statements: every bank statement that was scanned. Open one to look through what it added,
// change a line, take lines out of Money again or put left-out ones in.
import { memo, useCallback, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { ArrowRight, FileText, Trash2, Undo2 } from 'lucide-react';
import { useApp, useMe } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { PageHeader } from '@/components/Layout';
import { rowTitle } from '@/components/statement/RowCard';
import { accountFor, periodLabel, statementName, useStatementTools, useStatements } from '@/components/statement/tools';
import { SwipeActions } from '@/components/SwipeActions';
import { commitWithUndo } from '@/components/toast';
import { Button, Card, Empty, SectionTitle, Segmented, cx } from '@/components/ui';
import { askConfirm } from '@/features/me/ui/Confirm';
import { formatDate } from '@/lib/dates';
import { formatRM } from '@/lib/food/money';
import { dayKey } from '@/lib/food/time';
import { newId } from '@/lib/ops';
import { deleteStatementOps, describeOld, markKnown, oldImports, putInOps, rowFromMoney, takeOutOps, tidyOldOps, type StatementRow } from '@/lib/statement';
import { STATEMENT_FILES } from '@/lib/statementFiles';
import { MoneySheets, type MoneySheetsApi } from './MoneySheets';
import { AccountingRM, CatIcon, titleCaseWords } from './rows';
import { StatementLink, lines } from './StatementLink';
import { TZ } from './shared';

export function StatementsPage() {
  const me = useMe();
  const memberId = me?.id ?? 'default';
  const list = useStatements(memberId);
  const { openStatement } = useSheets();
  const file = useRef<HTMLInputElement>(null);

  return (
    <>
      <PageHeader title="Bank statements" back={{ to: '/spending', label: 'Money' }} />
      <div className="lg:max-w-xl">
        <input
          ref={file}
          type="file"
          accept={STATEMENT_FILES}
          multiple
          hidden
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = '';
            if (files.length) openStatement({ files });
          }}
        />
        <Button variant="primary" size="lg" className="w-full" onClick={() => file.current?.click()}>
          <FileText size={18} aria-hidden="true" /> Scan a statement
        </Button>
        <p className="mt-2 px-1 text-[13px] text-ink-3">A PDF or CSV from your bank or e-wallet, or screenshots of the list. Locked PDFs work too.</p>

        <OldImports memberId={memberId} />

        <section className="mt-9">
          <SectionTitle flush>Scanned</SectionTitle>
          {list.length ? (
            <Card className="divide-y divide-line overflow-hidden [--sep-inset:68px]">
              {list.map((s) => (
                <StatementLink key={s.id} s={s} />
              ))}
            </Card>
          ) : (
            <Card>
              <Empty icon={<FileText size={28} />} title="No statements yet" body="Every statement you scan stays here, so you can look through it, change it or take it out of Money again." />
            </Card>
          )}
        </section>
      </div>
    </>
  );
}

/** Statements read before v1.57 had the shop or person as the name. One tap puts it right. */
function OldImports({ memberId }: { memberId: string }) {
  const { tables } = useApp();
  const { categories } = useStatementTools(memberId);
  const old = useMemo(() => oldImports(tables, memberId), [tables, memberId]);
  const n = old.spends.length + old.incomes.length;
  if (!n) return null;
  const sample = old.spends.slice(0, 3).map((e) => {
    const d = describeOld(e.item, 'expense');
    return { id: e.id, name: e.item, what: d.what || e.category, who: d.who || e.item };
  });
  return (
    <section className="mt-9">
      <SectionTitle flush>From earlier scans</SectionTitle>
      <Card className="p-4">
        <p className="text-[15px] text-ink-2">
          {n === 1 ? '1 entry has' : `${n} entries have`} the shop or person as the name. Tidy up moves it to its own field and names what it was for.
        </p>
        {sample.length > 0 && (
          <ul className="mt-3 space-y-2 text-[13px]">
            {sample.map((s) => (
              <li key={s.id} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-ink-3">{titleCaseWords(s.name)}</span>
                <ArrowRight size={14} className="shrink-0 text-ink-3" aria-hidden="true" />
                <span className="min-w-0 flex-1 truncate text-ink">
                  <span className="font-medium">{s.what}</span>, {s.who}
                </span>
              </li>
            ))}
          </ul>
        )}
        <Button
          variant="tinted"
          className="mt-4 w-full"
          onClick={() => commitWithUndo(tidyOldOps(old, { id: newId(), bank: 'Earlier scans', file: '', memberId, ts: Date.now() }, categories, TZ), n === 1 ? 'Tidied 1 entry' : `Tidied ${n} entries`)}
        >
          Tidy up {n === 1 ? 'this entry' : `these ${n}`}
        </Button>
      </Card>
    </section>
  );
}

// ------------------------------------------------------------ one statement

type Tab = 'in' | 'left';

export function StatementPage() {
  const { id = '' } = useParams();
  const { tables } = useApp();
  const me = useMe();
  const memberId = me?.id ?? 'default';
  const nav = useNavigate();
  const { openStatement } = useSheets();
  const { known, accounts } = useStatementTools(memberId);
  const sheets = useRef<MoneySheetsApi>(null);
  const s = useStatements(memberId).find((x) => x.id === id);
  const [tab, setTab] = useState<Tab>('in');

  const saved = useMemo(
    () => (s ? [...s.spends.map((spend) => rowFromMoney({ spend }, TZ)), ...s.incomes.map((income) => rowFromMoney({ income }, TZ))].sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time)) : []),
    [s],
  );
  const left = useMemo(() => (s ? markKnown(s.waiting, known(s.id), false) : []), [s, known]);

  const edit = useCallback(
    (key: string) => {
      const spend = tables.expenses.find((e) => e.id === key);
      if (spend) return sheets.current?.editSpend(spend);
      const income = tables.incomes.find((i) => i.id === key);
      if (income) sheets.current?.editIncome(income);
    },
    [tables.expenses, tables.incomes],
  );
  const takeOut = useCallback((key: string) => s && commitWithUndo(takeOutOps(s, tables, TZ, new Set([key])), 'Taken out of Money'), [s, tables]);
  const putIn = useCallback(
    (key: string) => {
      if (!s) return;
      const like = s.spends[0] ?? s.incomes[0];
      commitWithUndo(putInOps(s, key, { scope: like?.scope ?? 'personal', account: like?.account ?? accountFor(s.bank, accounts), tz: TZ }), 'Added to Money');
    },
    [s, accounts],
  );

  if (!s) return <Navigate to="/spending/statements" replace />;

  const remove = async () => {
    const ok = await askConfirm({
      title: 'Delete this statement?',
      message: saved.length ? `The ${lines(saved.length)} it added stay in Money. To remove those too, take everything out of Money first.` : 'Its lines are not in Money, so they go with it.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    nav('/spending/statements', { replace: true });
    commitWithUndo(deleteStatementOps(s), 'Statement deleted');
  };

  const showing: Tab = saved.length && left.length ? tab : saved.length ? 'in' : 'left';
  const rows = showing === 'in' ? saved : left;
  return (
    <>
      <PageHeader title={statementName(s)} back={{ to: '/spending/statements', label: 'Bank statements' }} />
      <div className="lg:max-w-xl">
        <Card className="px-4 py-1 text-[15px]">
          <Fact label="Days">{periodLabel(s.from, s.to)}</Fact>
          {!s.fresh && (
            <>
              <Fact label="Money out">{formatRM(s.outSen)}</Fact>
              <Fact label="Money in">{formatRM(s.inSen)}</Fact>
            </>
          )}
          <Fact label="Scanned">{formatDate(dayKey(s.ts, TZ), true)}</Fact>
        </Card>

        {s.fresh ? (
          <Button variant="primary" size="lg" className="mt-4 w-full" onClick={() => openStatement({ id: s.id })}>
            Check {lines(left.length)}
          </Button>
        ) : null}

        {rows.length > 0 && (
          <section className="mt-8">
            {saved.length > 0 && left.length > 0 ? (
              <Segmented
                aria-label="Which lines"
                value={showing}
                onChange={setTab}
                options={[
                  { value: 'in', label: `In Money (${saved.length})` },
                  { value: 'left', label: `${s.fresh ? 'Waiting' : 'Left out'} (${left.length})` },
                ]}
              />
            ) : (
              <SectionTitle flush>{showing === 'in' ? 'In Money' : s.fresh ? 'Waiting' : 'Left out'}</SectionTitle>
            )}
            <Card key={showing} className={cx('drawer-in divide-y divide-line overflow-hidden [--sep-inset:64px]', saved.length > 0 && left.length > 0 && 'mt-3')}>
              {rows.map((r) => (showing === 'in' ? <Line key={r.key} r={r} onOpen={edit} onTakeOut={takeOut} /> : <Line key={r.key + r.date + r.sen} r={r} onPutIn={s.fresh ? undefined : putIn} />))}
            </Card>
            {showing === 'in' ? (
              <p className="mt-2 px-1 text-[13px] text-ink-3">Tap a line to change it. Swipe right to take it out of Money.</p>
            ) : (
              !s.fresh && (
                <Button variant="ghost" className="mt-1 w-full" onClick={() => openStatement({ id: s.id })}>
                  Change these before adding
                </Button>
              )
            )}
          </section>
        )}

        <div className="mt-9 space-y-2.5">
          {saved.length > 0 && (
            <Button
              variant="soft"
              size="lg"
              className="w-full"
              onClick={() => {
                commitWithUndo(takeOutOps(s, tables, TZ), `${lines(saved.length)} taken out of Money`);
                setTab('left');
              }}
            >
              <Undo2 size={18} aria-hidden="true" /> Take everything out of Money
            </Button>
          )}
          <Button variant="ghost" size="lg" className="w-full text-danger" onClick={() => void remove()}>
            <Trash2 size={18} aria-hidden="true" /> Delete this statement
          </Button>
        </div>
      </div>
      <MoneySheets ref={sheets} view="both" memberId={memberId} />
    </>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <p className="flex min-h-11 items-center justify-between gap-3">
      <span className="text-ink-2">{label}</span>
      <span className="text-right font-medium tabular-nums">{children}</span>
    </p>
  );
}

const Line = memo(function Line({ r, onOpen, onTakeOut, onPutIn }: { r: StatementRow; onOpen?: (key: string) => void; onTakeOut?: (key: string) => void; onPutIn?: (key: string) => void }) {
  const title = titleCaseWords(rowTitle(r));
  const why = r.dup ? 'In Money already' : r.own ? 'Your own money' : '';
  const body = (
    <>
      <CatIcon catKey={r.category} kind={r.kind} />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{title}</span>
        <span className="block truncate text-[13px] text-ink-3">{[formatDate(r.date), why || r.who].filter(Boolean).join(', ')}</span>
      </span>
      <AccountingRM sen={r.sen} {...(r.kind === 'income' ? { sign: '+' as const, className: 'text-ok' } : {})} />
    </>
  );
  const row = 'flex min-h-15 w-full items-center gap-3 px-4 py-2.5 text-left text-[15px]';
  if (!onOpen)
    return (
      <div className={row}>
        {body}
        {onPutIn && (
          <Button variant="tinted" size="sm" className="shrink-0" aria-label={`Add ${title} to Money`} onClick={() => onPutIn(r.key)}>
            Add
          </Button>
        )}
      </div>
    );
  return (
    <SwipeActions
      label={title}
      onEdit={() => onOpen(r.key)}
      {...(onTakeOut ? { leading: [{ label: 'Take out', tone: 'danger' as const, icon: <Undo2 size={18} strokeWidth={1.75} aria-hidden="true" />, onPress: () => onTakeOut(r.key) }], onFullSwipe: () => onTakeOut(r.key) } : {})}
    >
      <button type="button" onClick={() => onOpen(r.key)} className={cx(row, 'press-dim')}>
        {body}
      </button>
    </SwipeActions>
  );
});

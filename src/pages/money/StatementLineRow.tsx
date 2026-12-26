// In a spend or income that came from a bank statement: the bank's own words, and the way back to the statement.
import { Link } from 'react-router-dom';
import { ChevronRight, FileText } from 'lucide-react';
import { useApp } from '@/app/state';
import { isStatement } from '@/lib/statement';

export function StatementLineRow({ row, onOpen }: { row?: { statementId?: string; printed?: string }; onOpen: () => void }) {
  const { tables } = useApp();
  const s = row?.statementId ? tables.receipts.find((r) => r.id === row.statementId && isStatement(r)) : undefined;
  if (!s) return null;
  return (
    <Link to={`/spending/statements/${s.id}`} onClick={onOpen} className="mt-3 flex min-h-14 w-full items-center gap-3 rounded-2xl bg-muted px-4 py-2 text-left active:opacity-60">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-lg bg-bg text-ink-3">
        <FileText size={18} strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[15px] text-ink">From {s.bank ? `the ${s.bank} statement` : 'a bank statement'}</span>
        {row?.printed && <span className="block truncate text-[13px] text-ink-3">{row.printed.replace(/ \| /g, ', ')}</span>}
      </span>
      <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
    </Link>
  );
}

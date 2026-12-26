import { Link } from 'react-router-dom';
import { ChevronRight, FileText } from 'lucide-react';
import { periodLabel, statementName } from '@/components/statement/tools';
import type { Statement } from '@/lib/statement';
import { AccountingRM } from './rows';

export const lines = (n: number) => `${n} ${n === 1 ? 'line' : 'lines'}`;

/** A statement in a list: whose, which days, and where it stands. */
export function StatementLink({ s }: { s: Statement }) {
  return (
    <Link to={`/spending/statements/${s.id}`} className="press-dim flex min-h-16 items-center gap-3 px-4 py-2.5 text-[15px]">
      <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-xl bg-muted text-ink-2">
        <FileText size={18} strokeWidth={1.75} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{s.fresh && s.bank ? `${s.bank} statement` : statementName(s)}</span>
        <span className="block truncate text-[13px] text-ink-3">{[s.fresh ? `${lines(s.count)} to check` : '', periodLabel(s.from, s.to)].filter(Boolean).join(', ')}</span>
      </span>
      {!s.fresh && s.outSen > 0 && <AccountingRM sen={s.outSen} />}
      <ChevronRight size={18} className="-mr-1 shrink-0 text-ink-3" aria-hidden="true" />
    </Link>
  );
}

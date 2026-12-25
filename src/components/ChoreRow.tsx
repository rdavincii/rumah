import type { KeyboardEvent } from 'react';
import { AlertTriangle, Check, RotateCw } from 'lucide-react';
import { commit, useApp, useMe, useMembersMap } from '@/app/state';
import { completeChoreOps } from '@/lib/actions';
import { choreStatus, frequencyLabel } from '@/lib/chores';
import { relativeDays } from '@/lib/dates';
import type { Chore } from '@/lib/types';
import { invertOps } from '@/lib/ops';
import { appStore } from '@/app/state';
import { Avatar, cx } from './ui';
import { toast } from './toast';

export function ChoreRow({ chore, onOpen }: { chore: Chore; onOpen?: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const members = useMembersMap();
  const { status, days } = choreStatus(chore);
  const assignee = chore.assigneeId ? members.get(chore.assigneeId) : undefined;

  const done = () => {
    const ops = completeChoreOps(chore, tables.members, { memberId: me?.id });
    const inverse = invertOps(appStore.getState().tables, ops);
    commit(ops);
    const next = ops[1]?.t === 'upsert' ? (ops[1].row.assigneeId as string | undefined) : undefined;
    const nextName = chore.rotate && next ? members.get(next)?.name : undefined;
    toast(`${chore.name} done${nextName ? `. Next: ${nextName}` : ''}`, () => commit(inverse));
  };

  return (
    <div className="flex items-center gap-3 px-4 py-3">
      <button
        type="button"
        onClick={done}
        aria-label={`Mark ${chore.name} done`}
        className="hit-44 group -m-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition active:opacity-60"
      >
        <span
          className={cx(
            'flex h-7 w-7 items-center justify-center rounded-full border-2 transition',
            status === 'overdue' ? 'border-danger/60 group-hover:bg-danger-soft' : 'border-line group-hover:border-accent group-hover:bg-accent-soft',
          )}
        >
          <Check size={14} className="text-transparent group-hover:text-accent" strokeWidth={3} />
        </span>
      </button>
      <div
        className="min-w-0 flex-1 cursor-pointer"
        onClick={onOpen}
        {...(onOpen
          ? {
              role: 'button',
              tabIndex: 0,
              onKeyDown: (e: KeyboardEvent) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen();
                }
              },
            }
          : {})}
      >
        <p className="truncate text-[15px] font-medium">{chore.name}</p>
        <p className="mt-0.5 flex min-w-0 items-center gap-1.5 truncate text-xs tabular-nums">
          {status === 'overdue' ? (
            <span className="flex items-center gap-1 font-semibold text-danger">
              <AlertTriangle size={12} /> Overdue {-days} day{days === -1 ? '' : 's'}
            </span>
          ) : status === 'today' ? (
            <span className="font-semibold text-accent">Due today</span>
          ) : (
            <span className="text-ink-3">Due {relativeDays(chore.nextDue)}</span>
          )}
          <span className="text-ink-3">· {frequencyLabel(chore.frequencyDays)}</span>
          {chore.rotate && <RotateCw size={11} className="text-ink-3" />}
        </p>
      </div>
      {assignee ? <Avatar member={assignee} size={28} /> : <span className="text-xs text-ink-3">Anyone</span>}
    </div>
  );
}

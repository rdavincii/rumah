import type { KeyboardEvent } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';
import { commit, useApp, useMe, useMembersMap } from '@/app/state';
import { completeChoreOps } from '@/lib/actions';
import { choreStatus, frequencyLabel } from '@/lib/chores';
import { relativeDays } from '@/lib/dates';
import type { Chore } from '@/lib/types';
import { invertOps } from '@/lib/ops';
import { appStore } from '@/app/state';
import { Avatar, cx } from './ui';
import { Tick, useTickThen } from './Tick';
import { toast } from './toast';

export function ChoreRow({ chore, onOpen }: { chore: Chore; onOpen?: () => void }) {
  const { tables } = useApp();
  const me = useMe();
  const members = useMembersMap();
  const { status, days } = choreStatus(chore);
  const assignee = chore.assigneeId ? members.get(chore.assigneeId) : undefined;

  // The tick shows first, then the chore moves on to its next date.
  const [ticked, done] = useTickThen(() => {
    const ops = completeChoreOps(chore, tables.members, { memberId: me?.id });
    const inverse = invertOps(appStore.getState().tables, ops);
    commit(ops);
    const next = ops[1]?.t === 'upsert' ? (ops[1].row.assigneeId as string | undefined) : undefined;
    const nextName = chore.rotate && next ? members.get(next)?.name : undefined;
    toast(`${chore.name} done${nextName ? `. Next: ${nextName}` : ''}`, () => commit(inverse));
  });

  return (
    <div className="flex min-h-14 items-center gap-1 pr-4">
      <button
        type="button"
        data-sfx="tick"
        onClick={done}
        aria-label={`Mark ${chore.name} done`}
        className="grid size-12 shrink-0 place-items-center rounded-full"
      >
        <Tick on={ticked} tone={status === 'overdue' ? 'danger' : 'line'} />
      </button>
      <div
        className={cx('min-w-0 flex-1 cursor-pointer py-2', ticked && 'text-ink-3 line-through')}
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
        <p className="flex min-w-0 items-center gap-1.5 truncate text-[13px] leading-[18px]">
          {status === 'overdue' ? (
            <span className="flex items-center gap-1 font-medium text-danger">
              <AlertTriangle size={13} aria-hidden="true" /> Overdue {-days} day{days === -1 ? '' : 's'}
            </span>
          ) : status === 'today' ? (
            <span className="text-ink-2">Due today</span>
          ) : (
            <span className="text-ink-3">Due {relativeDays(chore.nextDue)}</span>
          )}
          <span className="text-ink-3">{frequencyLabel(chore.frequencyDays)}</span>
          {chore.rotate && <RotateCw size={12} className="shrink-0 text-ink-3" aria-label="Takes turns" />}
        </p>
      </div>
      {assignee ? <Avatar member={assignee} size={28} /> : <span className="text-[13px] text-ink-3">Anyone</span>}
    </div>
  );
}

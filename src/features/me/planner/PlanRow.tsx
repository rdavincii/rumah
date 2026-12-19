import { useState } from 'react';
import { Check, Repeat } from 'lucide-react';
import { cn } from '@/features/me/ui/cn';
import { setPlanDone } from '@/lib/me/actions';
import { useSettings } from '@/lib/me/data';
import { formatTime, relativeDay } from '@/lib/me/dates';
import type { Plan } from '@/lib/me/db';
import { PlanForm } from './PlanForm';
import { PRIORITY_LABEL, isOverdue, kindLabel } from './planData';

/** `flat` drops the row's own card so it can sit in a shared divided list (the To-do page). */
export function PlanRow({ plan, showDate = false, compact = false, flat = false }: { plan: Plan; showDate?: boolean; compact?: boolean; flat?: boolean }) {
  const { ctx, today, timeFormat, dateFormat } = useSettings();
  const [editing, setEditing] = useState(false);
  const done = plan.status === 'done';
  const overdue = isOverdue(plan, today);
  const when = plan.all_day ? 'All day' : plan.start_time ? `${formatTime(plan.start_time, timeFormat)}${plan.end_time ? ' – ' + formatTime(plan.end_time, timeFormat) : ''}` : null;

  return (
    <li className={cn('flex items-center gap-3', flat ? 'pl-1 pr-3.5' : 'bg-surface ring-1 ring-black/[0.04] dark:ring-white/[0.06] rounded-2xl pl-2 pr-3', flat ? 'py-1' : compact ? 'py-1.5' : 'py-2')}>
      <button type="button" role="checkbox" aria-checked={done} aria-label={`${plan.title}: ${done ? 'completed, tap to reopen' : 'tap to complete'}`}
        onClick={() => setPlanDone(ctx, plan, !done)}
        className="press size-11 grid place-items-center shrink-0">
        <span className={cn('size-6 rounded-full border-2 grid place-items-center transition-colors', done ? 'bg-accent border-accent text-accent-ink' : 'border-line')}>
          {done && <Check size={14} strokeWidth={3} className="dm-check" aria-hidden />}
        </span>
      </button>
      <button type="button" onClick={() => setEditing(true)} className="flex-1 min-w-0 text-left py-1 rounded-xl" aria-label={`Edit ${plan.title}`}>
        <span className={cn('block font-medium truncate', done && 'text-ink-2 line-through decoration-1')}>{plan.title}</span>
        <span className="flex flex-wrap items-center gap-x-2 text-xs text-ink-2">
          {showDate && <span className={overdue ? 'text-danger font-medium' : ''}>{relativeDay(plan.plan_date, today, dateFormat)}</span>}
          {when && <span>{when}</span>}
          {plan.kind !== 'task' && <span>{kindLabel(plan.kind)}</span>}
          {plan.category && <span>#{plan.category}</span>}
          {plan.priority === 3 && <span className="font-semibold text-ink">{PRIORITY_LABEL[3]} priority</span>}
          {plan.priority === 2 && <span>{PRIORITY_LABEL[2]} priority</span>}
          {plan.recurrence && <span className="inline-flex items-center gap-0.5"><Repeat size={11} aria-hidden /> repeats</span>}
          {overdue && !showDate && <span className="text-danger font-medium">Overdue</span>}
        </span>
      </button>
      {editing && <PlanForm open={editing} onClose={() => setEditing(false)} plan={plan} />}
    </li>
  );
}

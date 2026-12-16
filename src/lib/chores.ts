// Chore scheduling and rotation. Pure functions - see tests/chores.test.ts.
import type { Chore, Member } from './types';
import { addDays, calendarDaysBetween, isoDate } from './dates';

export type ChoreStatus = 'overdue' | 'today' | 'upcoming';

export function choreStatus(chore: Chore, now: Date = new Date()): { status: ChoreStatus; days: number } {
  const days = calendarDaysBetween(now, chore.nextDue);
  if (days < 0) return { status: 'overdue', days };
  if (days === 0) return { status: 'today', days };
  return { status: 'upcoming', days };
}

/** Next member in household order after `currentId` (wraps around). */
export function nextAssignee(members: Member[], currentId?: string): string | undefined {
  if (members.length === 0) return currentId;
  const i = members.findIndex((m) => m.id === currentId);
  return members[(i + 1) % members.length]!.id;
}

/**
 * Fields to update when a chore is completed. The next due date counts from
 * the completion day, so finishing late doesn't create a backlog.
 */
export function completeChore(
  chore: Chore,
  members: Member[],
  now: Date = new Date(),
): Pick<Chore, 'lastDone' | 'nextDue' | 'assigneeId'> {
  const freq = Math.max(1, Math.round(chore.frequencyDays || 1));
  return {
    lastDone: now.toISOString(),
    nextDue: isoDate(addDays(now, freq)),
    assigneeId: chore.rotate ? nextAssignee(members, chore.assigneeId) : chore.assigneeId,
  };
}

export function frequencyLabel(days: number): string {
  if (days === 1) return 'Daily';
  if (days === 7) return 'Weekly';
  if (days === 14) return 'Every 2 weeks';
  if (days === 30 || days === 31) return 'Monthly';
  if (days % 7 === 0) return `Every ${days / 7} weeks`;
  return `Every ${days} days`;
}

export function sortChores(chores: Chore[]): Chore[] {
  return [...chores].sort((a, b) => a.nextDue.localeCompare(b.nextDue) || a.name.localeCompare(b.name));
}

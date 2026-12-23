import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check, Droplets, Moon, Sun } from 'lucide-react';
import { cn } from '@/features/me/ui/cn';

/**
 * A 36pt row for the half-width Today cards (skincare, journal): icon, label, optional trailing note
 * and a round done mark. Plain rows on the card with a hairline between, no boxes inside the card.
 */
export function CompactRow({ period, label, done, highlight, note, to, onClick, ariaLabel }: {
  period: 'am' | 'pm' | 'bath';
  label: string;
  done: boolean;
  /** The one to do next (by time of day): the empty mark turns accent. */
  highlight?: boolean;
  note?: ReactNode;
  to?: string;
  onClick?: () => void;
  ariaLabel: string;
}) {
  const Icon = period === 'am' ? Sun : period === 'pm' ? Moon : Droplets;
  const body = (
    <>
      <Icon size={16} strokeWidth={1.75} aria-hidden className="shrink-0 text-ink-2" />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {note}
      {done ? (
        <span className="grid size-5 shrink-0 place-items-center rounded-full bg-accent text-accent-ink" aria-hidden>
          <Check size={12} strokeWidth={3} className="check-draw" />
        </span>
      ) : (
        <span className={cn('size-5 shrink-0 rounded-full border-2', highlight ? 'border-accent' : 'border-ink-2/40')} aria-hidden />
      )}
    </>
  );
  const cls = 'press flex h-9 w-full items-center gap-2 text-sm font-medium text-ink';
  return to ? (
    <Link to={to} aria-label={ariaLabel} className={cls}>{body}</Link>
  ) : (
    <button type="button" aria-pressed={done} aria-label={ariaLabel} onClick={onClick} className={cls}>{body}</button>
  );
}

/** Card frame shared by the compact skincare and journal cards, so the pair lines up. */
export function CompactRows({ children }: { children: ReactNode }) {
  return <div className="divide-y divide-line [--sep-inset:24px]">{children}</div>;
}

import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@/features/me/ui/cn';
import '@/features/me/me.css';

export function Card({ className, ...rest }: HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('bg-surface border border-line rounded-2xl shadow-[0_1px_2px_rgba(0,0,0,0.04)]', className)} {...rest} />;
}

export function Section({ title, action, children, className, id }: { title: string; action?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section className={cn('space-y-2', className)} aria-labelledby={id ? `${id}-h` : undefined}>
      <div className="flex items-center justify-between gap-3 px-1">
        <h2 id={id ? `${id}-h` : undefined} className="text-sm font-semibold text-ink-2 tracking-wide uppercase">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="text-center py-8 px-4">
      {icon && <div className="mx-auto mb-3 size-12 rounded-full bg-accent-soft text-accent grid place-items-center">{icon}</div>}
      <p className="tracking-tight font-semibold text-ink">{title}</p>
      {children && <p className="text-sm text-ink-2 mt-1 max-w-xs mx-auto">{children}</p>}
      {action && <div className="mt-4 flex justify-center">{action}</div>}
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('dm-skeleton rounded-xl', className)} aria-hidden />;
}

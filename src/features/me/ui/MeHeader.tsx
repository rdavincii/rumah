import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';
import { PageHeader } from '@/components/Layout';

/** Rumah page header with a small "back to Me" link above it. */
export function MeHeader({ title, subtitle, actions, sort, main, back = '/me', backLabel = 'Me' }: {
  title: string; subtitle?: string; actions?: ReactNode; sort?: ReactNode; main?: boolean; back?: string | null; backLabel?: string;
}) {
  return (
    <div>
      {back && (
        <Link to={back} className="-ml-1 mt-2 -mb-2 inline-flex min-h-9 items-center gap-0.5 rounded-lg pr-2 text-sm font-medium text-accent">
          <ChevronLeft size={18} aria-hidden /> {backLabel}
        </Link>
      )}
      <PageHeader title={title} subtitle={subtitle} actions={actions} sort={sort} main={main} />
    </div>
  );
}

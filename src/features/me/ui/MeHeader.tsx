import type { ReactNode } from 'react';
import { PageHeader } from '@/components/Layout';

/** Rumah page header with an iOS back button ("< Me") in the nav bar. */
export function MeHeader({ title, subtitle, actions, sort, main, back = '/me', backLabel = 'Me' }: {
  title: string; subtitle?: string; actions?: ReactNode; sort?: ReactNode; main?: boolean; back?: string | null; backLabel?: string;
}) {
  return <PageHeader title={title} subtitle={subtitle} actions={actions} sort={sort} main={main} back={back ? { to: back, label: backLabel } : undefined} />;
}

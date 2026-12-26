// On top of Money, what waits for you: receipts (and photos the script could not place) sent with the iPhone
// Shortcut, and bank statements that were read but not checked yet. Tapping one opens the usual check, or the
// photo scan; saving there takes it off this list.
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ChevronRight, ImageIcon, Receipt } from 'lucide-react';
import { remoteConfig, useApp } from '@/app/state';
import { useSheets } from '@/app/sheets';
import { useKnownStores } from '@/components/BuySheet';
import { DotSpinner } from '@/components/Dots';
import { useStatements } from '@/components/statement/tools';
import { SwipeActions } from '@/components/SwipeActions';
import { commitWithUndo, toast } from '@/components/toast';
import { Card, SectionTitle } from '@/components/ui';
import { friendlyAiError } from '@/lib/api';
import { formatDate } from '@/lib/dates';
import { rmToSen } from '@/lib/food/money';
import { dayKey, timeLabel } from '@/lib/food/time';
import { inboxDoneOps, sharedPhoto, usePhotoUrl, waitingPhotos } from '@/lib/inbox';
import { tidyStore } from '@/lib/receiptLines';
import type { InboxPhoto } from '@/lib/types';
import { warmAi } from '@/lib/warm';
import { setFabPhoto } from '@/pages/food/fabPhoto';
import { AccountingRM } from './rows';
import { StatementLink } from './StatementLink';
import { TZ } from './shared';

/** The first few photos are fetched as soon as the list shows, so a tap opens straight on the photo. */
const AHEAD = 3;

function sentAt(ts: number): string {
  const day = dayKey(ts, TZ);
  return `Added ${day === dayKey(Date.now(), TZ) ? 'today' : formatDate(day)}, ${timeLabel(ts, TZ)}`;
}

export function WaitingPhotos({ memberId }: { memberId: string }) {
  const { tables } = useApp();
  const { openReceipt } = useSheets();
  const nav = useNavigate();
  const [opening, setOpening] = useState<string | null>(null);
  const list = waitingPhotos(tables.inbox, memberId);
  const stores = useKnownStores();
  const statements = useStatements(memberId).filter((s) => s.fresh);
  const any = list.length > 0;
  useEffect(() => {
    if (any) warmAi();
  }, [any]);
  if (!any && !statements.length) return null;

  const open = async (p: InboxPhoto) => {
    const sent = { inboxId: p.id, at: Number(p.ts) || Date.now() };
    if (p.kind === 'receipt') return openReceipt({ sent, from: 'money' });
    // Not clear what it shows: the photo scan looks at it again, and tells meals and receipts apart itself.
    const cfg = remoteConfig();
    if (!cfg || opening) return;
    setOpening(p.id);
    try {
      setFabPhoto(await sharedPhoto(cfg, p.id), sent);
      nav(`/food?add=photo&t=${Date.now()}`);
    } catch (e) {
      toast(friendlyAiError((e as Error).message, 'Couldn’t open the photo.'));
      setOpening(null);
    }
  };

  return (
    <section className="mb-9 lg:max-w-md">
      <SectionTitle flush>To check</SectionTitle>
      <Card className="divide-y divide-line overflow-hidden [--sep-inset:68px]">
        {statements.map((s) => (
          <StatementLink key={s.id} s={s} />
        ))}
        {list.map((p, i) => (
          <Row
            key={p.id}
            p={p}
            name={p.kind === 'receipt' ? tidyStore(p.store, stores) || 'Receipt' : 'Photo to read again'}
            early={i < AHEAD}
            busy={opening === p.id}
            onOpen={() => void open(p)}
            onDelete={() => commitWithUndo(inboxDoneOps(tables, p.id), p.kind === 'receipt' ? 'Receipt removed' : 'Photo removed')}
          />
        ))}
      </Card>
    </section>
  );
}

function Row({ p, name, early, busy, onOpen, onDelete }: { p: InboxPhoto; name: string; early: boolean; busy: boolean; onOpen: () => void; onDelete: () => void }) {
  const thumb = usePhotoUrl(remoteConfig(), p.id, early).url;
  const Icon = p.kind === 'receipt' ? Receipt : ImageIcon;
  return (
    <SwipeActions label={name} onDelete={onDelete}>
      <button type="button" onClick={onOpen} disabled={busy} className="press-dim flex min-h-16 w-full items-center gap-3 px-4 py-2.5 text-left text-[15px]">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-xl bg-muted text-ink-2">
          {thumb ? <img src={thumb} alt="" className="animate-fade size-full object-cover" /> : <Icon size={18} strokeWidth={1.75} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium">{name}</span>
          <span className="block truncate text-[13px] text-ink-3">{sentAt(Number(p.ts) || 0)}</span>
        </span>
        {p.total ? <AccountingRM sen={rmToSen(p.total)} /> : null}
        {busy ? <DotSpinner size={16} /> : <ChevronRight size={18} strokeWidth={2} className="-mr-1 shrink-0 text-accent" aria-hidden="true" />}
      </button>
    </SwipeActions>
  );
}

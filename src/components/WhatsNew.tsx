import { useEffect, useState } from 'react';
import { Sheet } from '@/components/ui';
import { changelog, latestChangelogVersion } from '@/lib/changelog';

const SEEN_KEY = 'rumah.whatsNewSeen';

function releaseDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function readSeen(): string | null {
  try {
    return localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

export function markWhatsNewSeen() {
  try {
    localStorage.setItem(SEEN_KEY, latestChangelogVersion);
  } catch {
    /* private mode: nothing to remember */
  }
}

/** "What's new" sheet: every changelog entry, newest first. */
export function WhatsNewSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Sheet open={open} onClose={onClose} title="What's new">
      <div className="space-y-6 pb-2">
        {changelog.map((e, i) => (
          <section key={e.version} aria-labelledby={`whatsnew-${e.version}`}>
            <div className="mb-2 flex items-baseline justify-between gap-3">
              <h4 id={`whatsnew-${e.version}`} className="text-[15px] font-semibold">
                Version {e.version}
                {i === 0 && <span className="ml-2 text-[13px] font-medium text-accent">Latest</span>}
              </h4>
              <span className="shrink-0 text-[13px] text-ink-3 tabular-nums">{releaseDate(e.date)}</span>
            </div>
            <ul className="space-y-1.5 text-[15px] leading-snug text-ink-2">
              {e.items.map((t) => (
                <li key={t} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-[9px] size-1 shrink-0 rounded-full bg-ink-3" />
                  <span className="min-w-0">{t}</span>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Sheet>
  );
}

/**
 * Shows "What's new" once after the app updates to a version the person hasn't seen.
 * The setup screen calls markWhatsNewSeen(), so a fresh install never gets release notes on day one,
 * while people who used the app before this sheet existed (no stored version yet) see it once.
 */
export function WhatsNewAuto() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (latestChangelogVersion && readSeen() !== latestChangelogVersion) setOpen(true);
  }, []);
  return (
    <WhatsNewSheet
      open={open}
      onClose={() => {
        markWhatsNewSeen();
        setOpen(false);
      }}
    />
  );
}

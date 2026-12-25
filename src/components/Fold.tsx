import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cx } from './ui';

/** Which folded parts are open, kept while you move around the app. */
const opened = new Set<string>();

/** A part of a page that waits as one line, with its headline on the right, and opens in place. */
export function Fold({ id, title, note, children }: { id: string; title: ReactNode; note?: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(() => opened.has(id));
  return (
    <section className="overflow-hidden panel">
      <h2>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => {
            if (open) opened.delete(id);
            else opened.add(id);
            setOpen(!open);
          }}
          className="press-dim flex min-h-14 w-full items-center gap-3 px-4 text-left"
        >
          <span className="shrink-0 text-[17px] font-semibold">{title}</span>
          <span className="min-w-0 flex-1 truncate text-right text-[15px] text-ink-3">{!open && note}</span>
          <ChevronDown size={18} className={cx('shrink-0 text-ink-3 transition-transform duration-200', open && 'rotate-180')} aria-hidden="true" />
        </button>
      </h2>
      {open && <div className="drawer-in border-t border-sep">{children}</div>}
    </section>
  );
}

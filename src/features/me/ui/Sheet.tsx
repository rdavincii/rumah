import { useEffect, useId, useRef, type ReactNode } from 'react';
import { cn } from '@/features/me/ui/cn';

/**
 * A modal that is a bottom sheet on phones and a centred dialog on larger screens.
 * Built on the native <dialog> element: focus is trapped inside, Escape closes it,
 * and the page behind cannot be scrolled or tabbed to.
 */
export function Sheet({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog
      ref={ref} className="dm-sheet" aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); onClose(); }}
      onMouseDown={e => { if (e.target === ref.current) onClose(); }}
    >
      {open && (
        <div className={cn(
          'dm-sheet-panel bg-bg text-ink w-full min-w-0 flex flex-col overflow-hidden shadow-lg',
          'rounded-t-3xl sm:rounded-3xl max-h-[92dvh] sm:max-h-[85dvh]', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
        )}>
          <div className="mx-auto mt-1.5 h-[5px] w-9 shrink-0 rounded-full bg-ink-3/50 sm:hidden" aria-hidden="true" />
          {/* iOS sheet nav bar: Cancel / title for forms (the footer holds Save), title / Done otherwise. */}
          <div className="grid min-h-11 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-4 pb-1">
            <div className="min-w-0">
              {footer && <button type="button" onClick={onClose} className="press -ml-1 h-11 px-1 text-[17px] text-accent">Cancel</button>}
            </div>
            <h2 id={titleId} className="max-w-[60vw] truncate text-center text-[17px] font-semibold">{title}</h2>
            <div className="flex min-w-0 justify-end">
              {!footer && <button type="button" onClick={onClose} className="press -mr-1 h-11 px-1 text-[17px] font-semibold text-accent">Done</button>}
            </div>
          </div>
          <div className="min-w-0 px-4 pb-4 pt-2 overflow-y-auto overflow-x-hidden scroll-contain flex-1">{children}</div>
          {footer && <div className="hairline-t px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0 bg-bg sm:rounded-b-3xl">{footer}</div>}
          {!footer && <div className="pb-[env(safe-area-inset-bottom)]" />}
        </div>
      )}
    </dialog>
  );
}

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/features/me/ui/cn';
import { IconButton } from './Button';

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
          'dm-sheet-panel bg-bg text-ink w-full flex flex-col shadow-lg',
          'rounded-t-[22px] sm:rounded-[22px] max-h-[92dvh] sm:max-h-[85dvh]', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
        )}>
          <div className="mx-auto mt-2 h-[5px] w-9 shrink-0 rounded-full bg-ink-3/40 sm:hidden" aria-hidden="true" />
          <div className="flex items-center justify-between gap-2 pl-5 pr-2 pt-1 pb-1 shrink-0">
            <h2 id={titleId} className="tracking-tight text-lg font-semibold truncate">{title}</h2>
            <IconButton label="Close" onClick={onClose}><X size={20} /></IconButton>
          </div>
          <div className="min-w-0 px-5 pb-4 pt-2 overflow-y-auto overflow-x-hidden scroll-contain flex-1">{children}</div>
          {footer && <div className="px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-line shrink-0 bg-bg sm:rounded-b-3xl">{footer}</div>}
          {!footer && <div className="pb-[env(safe-area-inset-bottom)]" />}
        </div>
      )}
    </dialog>
  );
}

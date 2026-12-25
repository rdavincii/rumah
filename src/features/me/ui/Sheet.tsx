import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/features/me/ui/cn';
import { motionOff, playSheetExit, SHEET_MS, SheetHost, useSheetDrag } from '@/components/ui';

/**
 * A modal that is a bottom sheet on phones and a centred dialog on larger screens.
 * Built on the native <dialog> element: focus is trapped inside, Escape closes it,
 * and the page behind cannot be scrolled or tabbed to. Moves like the app's other sheets
 * (Sheet in components/ui): slides up, slides down on close, and drags down to dismiss.
 */
export function Sheet({ open, onClose, title, children, footer, wide }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode; wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  /** Sheets opened from inside this one are drawn in it: a modal dialog covers the rest of the page. */
  const [host, setHost] = useState<HTMLDialogElement | null>(null);
  const hold = useCallback((el: HTMLDialogElement | null) => {
    ref.current = el;
    setHost(el);
  }, []);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const releasedAt = useRef(0);
  const live = useRef(false);
  // While closing, keep showing what was on screen (callers often clear the data with the flag).
  const last = useRef({ title, children, footer });
  if (open) last.current = { title, children, footer };
  const [mounted, setMounted] = useState(open);
  const [shown, setShown] = useState(false);
  if (open && !mounted) setMounted(true);
  live.current = open && shown;
  if (open) releasedAt.current = 0;

  // Unmounted while open (`{x && <Sheet open />}`): leave a copy behind that slides away.
  useLayoutEffect(() => () => {
    const root = rootRef.current;
    if (live.current && root && !motionOff()) playSheetExit(root, releasedAt.current);
  }, []);

  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open) {
      if (!mounted) return;
      const resetTop = () => {
        if (bodyRef.current) bodyRef.current.scrollTop = 0;
        panelRef.current?.querySelectorAll<HTMLElement>('.overflow-y-auto').forEach((el) => {
          el.scrollTop = 0;
        });
      };
      if (!d.open) {
        d.showModal();
        // Land focus on the sheet itself, not its first button (which would show a focus ring on Cancel).
        panelRef.current?.focus({ preventScroll: true });
      }
      if (panelRef.current) panelRef.current.style.transform = '';
      resetTop();
      panelRef.current?.getBoundingClientRect();
      // The timer covers tabs where animation frames are paused and resets any browser auto-focus scroll.
      const go = () => {
        resetTop();
        setShown(true);
      };
      const id = requestAnimationFrame(go);
      const t = setTimeout(go, 50);
      return () => { cancelAnimationFrame(id); clearTimeout(t); };
    }
    setShown(false);
    if (!mounted) return;
    const finish = () => { if (d.open) d.close(); setMounted(false); };
    if (motionOff()) { finish(); return; }
    const t = setTimeout(finish, SHEET_MS);
    return () => clearTimeout(t);
  }, [open, mounted]);

  const dragHandlers = useSheetDrag(panelRef, closeRef, releasedAt);
  const c = last.current;
  const state = open && shown ? 'open' : 'closed';

  return (
    <dialog
      ref={hold} className="dm-sheet" aria-labelledby={titleId}
      onCancel={e => { e.preventDefault(); onClose(); }}
    >
      {mounted && (
        <div ref={rootRef} className={cn('fixed inset-0 z-50 flex items-end justify-center overscroll-contain sm:items-center', !open && 'pointer-events-none')}>
          <div data-state={state} className="sheet-backdrop touch-none absolute inset-0 bg-scrim" onClick={onClose} />
          <div ref={panelRef} tabIndex={-1} style={{ outline: 'none' }} data-state={state} className={cn(
            'sheet-panel relative bg-surface text-ink w-full min-w-0 flex flex-col overflow-hidden shadow-lg',
            'rounded-t-3xl sm:rounded-3xl max-h-[92dvh] sm:max-h-[85dvh]', wide ? 'sm:max-w-2xl' : 'sm:max-w-lg',
          )}>
            <div className="shrink-0 touch-none" {...dragHandlers}>
              <div className="mx-auto mt-2 h-[5px] w-10 rounded-full bg-line sm:hidden" aria-hidden="true" />
              {/* iOS sheet nav bar: Cancel / title for forms (the footer holds Save), title / Done otherwise. */}
              <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 px-4 pb-1">
                <div className="min-w-0">
                  {c.footer && <button type="button" onClick={onClose} className="press -ml-1 h-11 px-1 text-[17px] text-ink-2">Cancel</button>}
                </div>
                <h2 id={titleId} className="max-w-[60vw] truncate text-center text-[17px] font-semibold">{c.title}</h2>
                <div className="flex min-w-0 justify-end">
                  {!c.footer && <button type="button" onClick={onClose} className="press -mr-1 h-11 px-1 text-[17px] font-semibold text-accent">Done</button>}
                </div>
              </div>
            </div>
            <div ref={bodyRef} className="min-w-0 px-4 pb-4 pt-2 overflow-y-auto overflow-x-hidden scroll-contain flex-1"><SheetHost.Provider value={host}>{c.children}</SheetHost.Provider></div>
            {c.footer && <div className="hairline-t px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] shrink-0 bg-surface sm:rounded-b-3xl"><SheetHost.Provider value={host}>{c.footer}</SheetHost.Provider></div>}
            {!c.footer && <div className="pb-[env(safe-area-inset-bottom)]" />}
          </div>
        </div>
      )}
    </dialog>
  );
}

// iOS action sheet: Take photo / Choose photo / Cancel (same look as the money receipt sheet).
// Renders in a portal so it covers the screen even inside transformed lists.
import { useRef } from 'react';
import { createPortal } from 'react-dom';

export function PhotoSourceSheet({
  open, title, onPick, onClose,
}: {
  open: boolean;
  title: string;
  onPick: (file: File) => void;
  onClose: () => void;
}) {
  const takeRef = useRef<HTMLInputElement>(null);
  const chooseRef = useRef<HTMLInputElement>(null);
  const picked = (f: File | undefined) => {
    if (f) onPick(f);
  };
  return (
    <>
      {/* Inputs stay mounted so the picker can answer after the sheet has closed. */}
      <input ref={takeRef} type="file" accept="image/*" capture="environment" hidden onChange={(e) => { picked(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={chooseRef} type="file" accept="image/*" hidden onChange={(e) => { picked(e.target.files?.[0]); e.target.value = ''; }} />
      {open &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={title}>
            <div className="animate-fade absolute inset-0 bg-black/40" onClick={onClose} />
            <div className="animate-sheet pb-safe relative w-full max-w-lg px-2 pb-2">
              <div className="divide-y divide-line overflow-hidden rounded-[14px] bg-surface">
                <p className="px-4 py-3 text-center text-[13px] text-ink-3">{title}</p>
                <button
                  type="button"
                  onClick={() => {
                    takeRef.current?.click();
                    onClose();
                  }}
                  className="h-14 w-full text-[19px] text-accent active:bg-muted"
                >
                  Take photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    chooseRef.current?.click();
                    onClose();
                  }}
                  className="h-14 w-full text-[19px] text-accent active:bg-muted"
                >
                  Choose photo
                </button>
              </div>
              <button type="button" onClick={onClose} className="mt-2 h-14 w-full rounded-[14px] bg-surface text-[19px] font-semibold text-accent active:bg-muted">
                Cancel
              </button>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

// iOS action sheet: Take photo / Choose photo / Cancel (same look as the money receipt sheet).
// Renders in a portal so it covers the screen even inside transformed lists.
import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Camera } from 'lucide-react';

export function PhotoSourceSheet({
  open, title, onPick, onClose, onRemove,
}: {
  open: boolean;
  title: string;
  onPick: (file: File) => void;
  onClose: () => void;
  /** Offer "Remove photo" (when there is one). */
  onRemove?: () => void;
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
                {onRemove && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemove();
                      onClose();
                    }}
                    className="h-14 w-full text-[19px] text-danger active:bg-muted"
                  >
                    Remove photo
                  </button>
                )}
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

/**
 * A 44px square on the left of a meal title: a camera when the meal has no photo, else its
 * thumbnail. Either opens the Take / Choose photo sheet (with Remove when there is a photo).
 */
export function PhotoButton({ src, name, onPick, onRemove, className = 'bg-muted' }: { src: string | null; name: string; onPick: (file: File) => void; onRemove?: () => void; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-label={src ? `Change the photo of ${name}` : `Add a photo of ${name}`}
        onClick={() => setOpen(true)}
        className={`flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-[10px] text-accent active:opacity-60 ${className}`}
      >
        {src ? (
          <img src={src} alt="" width={44} height={44} decoding="async" className="size-full object-cover" />
        ) : (
          <Camera size={20} strokeWidth={1.75} aria-hidden />
        )}
      </button>
      <PhotoSourceSheet open={open} title={src ? 'Meal photo' : 'Add a meal photo'} onPick={onPick} onClose={() => setOpen(false)} onRemove={src ? onRemove : undefined} />
    </>
  );
}

// A photo on the whole screen, for reading small print: tap to make it twice as big, drag to move around.
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cx } from './ui';

export function PhotoViewer({ src, alt, onClose }: { src: string; alt: string; onClose: () => void }) {
  const [big, setBig] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation(); // the sheet under it stays open
      onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
  return createPortal(
    <div className="animate-fade fixed inset-0 z-[80] bg-black" role="dialog" aria-modal="true" aria-label={alt}>
      <div className="grid h-full place-items-center overflow-auto overscroll-contain">
        <button type="button" aria-label={big ? 'Show the whole photo' : 'Make the photo bigger'} onClick={() => setBig((b) => !b)} className={cx('block', big ? 'w-[200vw] max-w-[1600px]' : 'h-full w-full')}>
          <img src={src} alt={alt} className={cx('mx-auto', big ? 'h-auto w-full' : 'h-full max-h-dvh w-full object-contain')} />
        </button>
      </div>
      <button
        type="button"
        autoFocus
        onClick={onClose}
        aria-label="Close photo"
        className="absolute right-3 top-[max(0.75rem,env(safe-area-inset-top))] grid size-11 place-items-center rounded-full bg-black/60 text-white active:opacity-60"
      >
        <X size={22} aria-hidden="true" />
      </button>
    </div>,
    document.body,
  );
}

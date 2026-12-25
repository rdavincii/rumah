// "Receipt photo" on a spend that was saved from a receipt: a small picture, and the whole photo with a tap.
import { useState } from 'react';
import { ChevronRight, ImageIcon } from 'lucide-react';
import { remoteConfig } from '@/app/state';
import { DotSpinner } from '@/components/Dots';
import { PhotoViewer } from '@/components/PhotoViewer';
import { toast } from '@/components/toast';
import { friendlyAiError } from '@/lib/api';
import { usePhotoUrl } from '@/lib/inbox';

export function ReceiptPhotoRow({ receiptId }: { receiptId: string }) {
  const [open, setOpen] = useState(false);
  const { url, error, again } = usePhotoUrl(remoteConfig(), receiptId, true);
  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (url) return setOpen(true);
          if (!error) return;
          toast(friendlyAiError(error, 'Couldn’t open the photo.'));
          again();
        }}
        className="mt-3 flex min-h-14 w-full items-center gap-3 rounded-2xl bg-muted px-4 py-2 text-left active:opacity-60"
      >
        <span className="grid size-10 shrink-0 place-items-center overflow-hidden rounded-lg bg-bg text-ink-3">
          {url ? <img src={url} alt="" width={40} height={40} className="size-10 object-cover object-top" /> : error ? <ImageIcon size={18} aria-hidden="true" /> : <DotSpinner size={16} />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] text-ink">Receipt photo</span>
          {error && !url && <span className="block truncate text-[13px] text-ink-3">Couldn’t open it. Tap to try again</span>}
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-3" aria-hidden="true" />
      </button>
      {open && url && <PhotoViewer src={url} alt="Receipt photo" onClose={() => setOpen(false)} />}
    </>
  );
}

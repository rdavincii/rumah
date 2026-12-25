// What a meal, receipt or statement photo looks like while it is being read.
import { useEffect, useState } from 'react';
import { DotSpinner } from '@/components/Dots';
import { DotPhoto } from './DotPhoto';

export { useCountUp, useStaggerScanItems } from './scanMotion';

/** The photo turning into dots, with what is happening under it. */
export function PhotoScanStage({ photoUrl, alt = 'Photo being read', label, maxHeight = 380 }: { photoUrl?: string | null; alt?: string; label: string; maxHeight?: number }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    setSlow(false);
    const id = window.setTimeout(() => setSlow(true), 9000);
    return () => window.clearTimeout(id);
  }, [photoUrl]);
  return (
    <div>
      {photoUrl && <DotPhoto src={photoUrl} alt={alt} mode="read" maxHeight={maxHeight} />}
      <p role="status" className="flex items-center justify-center gap-2 px-4 pt-3.5 pb-1 text-[15px] font-medium text-ink">
        <DotSpinner size={15} />
        {slow ? 'Still reading. This one takes a little longer' : label}
      </p>
    </div>
  );
}

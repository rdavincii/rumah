import { useEffect, useMemo, useRef, useState } from 'react';
import { friendlyAiError, isRetryableAiError } from '@/lib/api';
import { dismissJob, startJob, useJob } from '@/lib/jobs';
import { prepareImage } from '@/lib/photos';

export interface PackPhoto {
  /** The photo being read, to show it turning into dots. */
  url: string | null;
  busy: boolean;
  error: string | null;
  /** Same photo again, when the AI was only busy. */
  retry: (() => void) | null;
  read: (file: File) => Promise<void>;
  clear: () => void;
}

/**
 * Reads one photo (a pack, a nutrition label) with the sheet still open: the answer goes to `onDone` straight away.
 * Closed before that, it carries on in the background and `onDone` runs when the person taps Review.
 */
export function usePackPhoto<T>(opts: { label: string; doneLabel: (r: T) => string; work: (img: { data: string; mime: string }) => Promise<T>; onDone: (r: T, file: File) => void; maxSide?: number }): PackPhoto {
  const [file, setFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [again, setAgain] = useState(false);
  const job = useJob(jobId);
  const last = useRef<{ file: File; img: { data: string; mime: string } } | null>(null);
  const url = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  const o = useRef(opts);
  o.current = opts;

  const go = () => {
    const x = last.current;
    if (!x) return;
    setError(null);
    setJobId(startJob<T>({ label: o.current.label, work: () => o.current.work(x.img), doneLabel: o.current.doneLabel, review: (r) => o.current.onDone(r, x.file) }));
  };
  const read = async (f: File) => {
    setFile(f);
    setError(null);
    try {
      last.current = { file: f, img: await prepareImage(f, o.current.maxSide ?? 1024, 0.75) };
      go();
    } catch (e) {
      setFile(null);
      setError((e as Error).message || 'That photo could not be opened.');
    }
  };
  const clear = () => {
    setFile(null);
    setError(null);
  };

  useEffect(() => {
    if (!job || !jobId || job.status === 'running') return;
    dismissJob(jobId);
    setJobId(null);
    if (job.status === 'done') {
      o.current.onDone(job.result as T, last.current!.file);
      return;
    }
    setFile(null);
    setError(friendlyAiError(job.error, 'That photo could not be read. Try a closer, brighter one.'));
    setAgain(isRetryableAiError(job.error));
  }, [job, jobId]);

  return { url, busy: !!file && !error, error, retry: error && again && last.current ? () => (setFile(last.current!.file), go()) : null, read, clear };
}

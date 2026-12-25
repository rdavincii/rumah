// Background jobs: slow network work (Gemini product / receipt reading, photo
// uploads) that keeps running while you use the rest of the app. Lives at
// module level so closing the sheet that started a job doesn't cancel it.
//
// iPhone browsers pause JavaScript when Rumah is in the background or the
// screen locks, so jobs only progress while the app is open; one that was
// interrupted reports an error and can be retried.
import { useSyncExternalStore } from 'react';
import { play } from './sfx';

export type JobStatus = 'running' | 'done' | 'error';

export interface Job<T = unknown> {
  id: string;
  /** Short description, e.g. "Reading product photo". */
  label: string;
  status: JobStatus;
  startedAt: number;
  finishedAt?: number;
  result?: T;
  error?: string;
  /** What "Review" does once the job is done. Omit for silent jobs. */
  review?: (result: T) => void;
  /** What "Review" does if the job failed (e.g. fill the meal in by hand, keeping the photo). */
  fallback?: (error: string) => void;
  /** Done-label, e.g. "Cosmoderm Serum ready". */
  doneLabel?: string;
  seen?: boolean;
}

let jobs: Job[] = [];
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const jobStore = {
  subscribe(fn: () => void) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  get: (): Job[] => jobs,
};

let seq = 0;

function update(id: string, patch: Partial<Job>) {
  jobs = jobs.map((j) => (j.id === id ? { ...j, ...patch } : j));
  emit();
}

/** Heard only when the job is waiting in the tray. A screen that is still open takes its result at once and has its own sounds. */
function chime(id: string, name: 'done' | 'error') {
  setTimeout(() => jobs.some((j) => j.id === id) && play(name), 80);
}

/**
 * Run `work` in the background. `onDone` maps the result to a label shown
 * in the job tray; `review` runs when the user taps it.
 */
export function startJob<T>(opts: {
  label: string;
  work: () => Promise<T>;
  review?: (result: T) => void;
  fallback?: (error: string) => void;
  doneLabel?: (result: T) => string;
  /** Called on success even if the user never taps Review (e.g. to save an uploaded photo URL). */
  onSuccess?: (result: T) => void;
  onError?: (message: string) => void;
}): string {
  const id = `job${++seq}`;
  const job: Job<T> = { id, label: opts.label, status: 'running', startedAt: Date.now(), review: opts.review, fallback: opts.fallback };
  jobs = [...jobs, job as Job];
  emit();
  opts
    .work()
    .then((result) => {
      opts.onSuccess?.(result);
      update(id, { status: 'done', result, finishedAt: Date.now(), doneLabel: opts.doneLabel?.(result) });
      if (opts.review) chime(id, 'done');
      // Silent jobs (no review step) disappear on their own.
      if (!opts.review) setTimeout(() => dismissJob(id), 2500);
    })
    .catch((e: unknown) => {
      const message = (e as Error)?.message || String(e);
      opts.onError?.(message);
      update(id, { status: 'error', error: message, finishedAt: Date.now() });
      chime(id, 'error');
    });
  return id;
}

export function dismissJob(id: string) {
  jobs = jobs.filter((j) => j.id !== id);
  emit();
}

export function reviewJob(id: string) {
  const j = jobs.find((x) => x.id === id);
  if (!j) return;
  if (j.status === 'error' && j.fallback) {
    dismissJob(id);
    j.fallback(j.error ?? '');
    return;
  }
  if (j.status !== 'done') return;
  dismissJob(id);
  j.review?.(j.result);
}

export function runningCount(): number {
  return jobs.filter((j) => j.status === 'running').length;
}

export function useJobs(): Job[] {
  return useSyncExternalStore(jobStore.subscribe, jobStore.get);
}

export function useJob(id: string | null): Job | undefined {
  const all = useJobs();
  return id ? all.find((j) => j.id === id) : undefined;
}

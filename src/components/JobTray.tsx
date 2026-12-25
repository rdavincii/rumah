import { useEffect, useState } from 'react';
import { DotSpinner } from '@/components/Dots';
import { AlertCircle, CheckCircle2, X } from 'lucide-react';
import { dismissJob, reviewJob, useJobs, type Job } from '@/lib/jobs';

const QUIET_MS = 5000;

/** Floating list of background jobs (Gemini reads, photo uploads) above the tab bar. */
export function JobTray() {
  const all = useJobs();
  const [, tick] = useState(0);
  const running = all.some((j) => j.status === 'running');
  // Storing a photo has nothing to review: it only shows when it takes long or fails.
  const jobs = all.filter((j) => j.review || j.status === 'error' || (j.status === 'running' && Date.now() - j.startedAt > QUIET_MS));
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  // Toasts stand on top of the tray instead of covering it.
  useEffect(() => {
    document.documentElement.style.setProperty('--tray', `${jobs.length * 64}px`);
  }, [jobs.length]);

  if (jobs.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(88px+env(safe-area-inset-bottom))] z-40 flex flex-col items-center gap-2 px-4 md:bottom-5 md:pl-58">
      {jobs.map((j) => (
        <JobPill key={j.id} job={j} />
      ))}
    </div>
  );
}

function JobPill({ job }: { job: Job }) {
  const secs = Math.round(((job.finishedAt ?? Date.now()) - job.startedAt) / 1000);
  const canReview = (job.status === 'done' && !!job.review) || (job.status === 'error' && !!job.fallback);
  return (
    <div className="animate-sheet pointer-events-auto flex min-h-14 w-full max-w-md items-center gap-3 rounded-2xl bg-raised px-4 py-2 text-[15px] shadow-[0_8px_24px_var(--shade)]">
      {job.status === 'running' && <DotSpinner size={18} className="text-accent" />}
      {job.status === 'done' && <CheckCircle2 size={18} className="shrink-0 text-accent" />}
      {job.status === 'error' && <AlertCircle size={18} className="shrink-0 text-danger" />}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {job.status === 'done' ? job.doneLabel ?? job.label : job.label}
        </p>
        <p className="truncate text-[13px] text-ink-3">
          {job.status === 'running' ? `${secs} s so far. You can keep using Rumah.` : job.status === 'error' ? job.error : `took ${secs} s`}
        </p>
      </div>
      {canReview && (
        <button
          type="button"
          onClick={() => reviewJob(job.id)}
          className="hit-44 h-9 shrink-0 rounded-xl bg-accent px-3.5 text-[15px] font-semibold text-accent-ink"
        >
          Review
        </button>
      )}
      {job.status !== 'running' && (
        <button type="button" aria-label="Dismiss" onClick={() => dismissJob(job.id)} className="-mr-2 grid size-11 shrink-0 place-items-center rounded-xl text-ink-3">
          <X size={16} />
        </button>
      )}
    </div>
  );
}

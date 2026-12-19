import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, X } from 'lucide-react';
import { dismissJob, reviewJob, useJobs, type Job } from '@/lib/jobs';

/** Floating list of background jobs (Gemini reads, photo uploads) above the tab bar. */
export function JobTray() {
  const jobs = useJobs();
  const [, tick] = useState(0);
  const running = jobs.some((j) => j.status === 'running');
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, [running]);

  if (jobs.length === 0) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-[calc(76px+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-xl flex-col gap-2 pl-4 pr-[88px]">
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
    <div className="animate-sheet pointer-events-auto flex min-h-12 items-center gap-2.5 rounded-2xl border border-line bg-surface px-3 py-2 text-sm shadow-lg shadow-black/10">
      {job.status === 'running' && <Loader2 size={18} className="shrink-0 animate-spin text-accent" />}
      {job.status === 'done' && <CheckCircle2 size={18} className="shrink-0 text-accent" />}
      {job.status === 'error' && <AlertCircle size={18} className="shrink-0 text-danger" />}
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {job.status === 'done' ? job.doneLabel ?? job.label : job.label}
        </p>
        <p className="truncate text-xs text-ink-3">
          {job.status === 'running' ? `${secs} s · keep using Rumah` : job.status === 'error' ? job.error : `took ${secs} s`}
        </p>
      </div>
      {canReview && (
        <button
          type="button"
          onClick={() => reviewJob(job.id)}
          className="h-8 shrink-0 rounded-xl bg-accent px-3 text-[13px] font-semibold text-accent-ink active:opacity-60"
        >
          Review
        </button>
      )}
      {job.status !== 'running' && (
        <button type="button" aria-label="Dismiss" onClick={() => dismissJob(job.id)} className="shrink-0 p-1 text-ink-3">
          <X size={16} />
        </button>
      )}
    </div>
  );
}

import { describe, expect, it, vi } from 'vitest';
import { jobStore, reviewJob, startJob } from '@/lib/jobs';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('jobs: Review after a failure', () => {
  it('runs the fallback when a failed job is reviewed', async () => {
    const fallback = vi.fn();
    const review = vi.fn();
    const id = startJob({ label: 'Reading', work: () => Promise.reject(new Error('AI busy')), review, fallback });
    await flush();
    expect(jobStore.get().find((j) => j.id === id)?.status).toBe('error');
    reviewJob(id);
    expect(fallback).toHaveBeenCalledWith('AI busy');
    expect(review).not.toHaveBeenCalled();
    expect(jobStore.get().some((j) => j.id === id)).toBe(false);
  });

  it('does nothing for a failed job without a fallback', async () => {
    const id = startJob({ label: 'Reading', work: () => Promise.reject(new Error('x')), review: vi.fn() });
    await flush();
    reviewJob(id);
    expect(jobStore.get().some((j) => j.id === id)).toBe(true);
  });

  it('still reviews a finished job', async () => {
    const review = vi.fn();
    const id = startJob({ label: 'Reading', work: () => Promise.resolve(5), review, fallback: vi.fn() });
    await flush();
    reviewJob(id);
    expect(review).toHaveBeenCalledWith(5);
  });
});

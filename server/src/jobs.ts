import { randomUUID } from 'node:crypto';
import type { AnalysisResult, JobStatus } from '../../shared/guide';

interface Job {
  status: JobStatus;
  result: AnalysisResult | null;
  controller: AbortController;
  expiresAt: number;
}

/**
 * In-memory job store. Nothing is written to disk: uploaded bytes, extracted content and
 * results live only in this process and are removed on DELETE, on expiry, or on restart.
 * Job ids are random UUIDs and act as the only handle to a job.
 */
export class JobStore {
  private jobs = new Map<string, Job>();
  private sweeper: NodeJS.Timeout;

  constructor(private ttlMs: number) {
    this.sweeper = setInterval(() => this.sweep(), Math.min(ttlMs, 60_000));
    this.sweeper.unref();
  }

  create(): { id: string; signal: AbortSignal } {
    const id = randomUUID();
    const controller = new AbortController();
    this.jobs.set(id, {
      status: { id, stage: 'queued', progress: 0, message: 'U redu čekanja…', fileWarnings: [] },
      result: null,
      controller,
      expiresAt: Date.now() + this.ttlMs,
    });
    return { id, signal: controller.signal };
  }

  get(id: string): Job | undefined {
    const job = this.jobs.get(id);
    if (job && job.expiresAt < Date.now()) {
      this.delete(id);
      return undefined;
    }
    return job;
  }

  update(id: string, patch: Partial<JobStatus> & { fileWarning?: string }): void {
    const job = this.jobs.get(id);
    if (!job) return;
    const { fileWarning, ...rest } = patch;
    job.status = { ...job.status, ...rest };
    if (fileWarning && !job.status.fileWarnings.includes(fileWarning)) job.status.fileWarnings.push(fileWarning);
  }

  finish(id: string, result: AnalysisResult): void {
    const job = this.jobs.get(id);
    if (!job) return;
    job.result = result;
    job.status = { ...job.status, stage: 'done', progress: 1, message: 'Gotovo' };
    // Give the app a full TTL window to download the result, then it's gone.
    job.expiresAt = Date.now() + this.ttlMs;
  }

  fail(id: string, error: string): void {
    const job = this.jobs.get(id);
    if (!job) return;
    job.status = { ...job.status, stage: 'error', error, message: 'Greška' };
  }

  /** Cancels any running work and removes all data for the job. */
  delete(id: string): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    job.controller.abort();
    job.result = null;
    this.jobs.delete(id);
    return true;
  }

  size(): number {
    return this.jobs.size;
  }

  private sweep(): void {
    const now = Date.now();
    for (const [id, job] of this.jobs) if (job.expiresAt < now) this.delete(id);
  }

  close(): void {
    clearInterval(this.sweeper);
    for (const id of [...this.jobs.keys()]) this.delete(id);
  }
}

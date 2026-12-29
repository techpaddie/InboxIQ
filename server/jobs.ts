import type { Job, Settings } from '../shared/types';
import type { Store } from './db';
import type { Engine } from './verify/engine';

type Item = { email: string; original: string };

export class JobRunner {
  private current?: { id: number; ctrl: AbortController; started: number; done: number; remaining: number };
  private loop?: Promise<void>;
  private stopped = false;

  constructor(private store: Store, private engine: Engine, private settings: () => Settings) {}

  start() {
    if (this.loop || this.stopped) return;
    this.loop = this.run().finally(() => {
      this.loop = undefined;
      if (!this.stopped && this.store.nextJob()) this.start();
    });
  }

  private async run() {
    for (let job = this.store.nextJob(); job && !this.stopped; job = this.store.nextJob()) {
      try {
        await this.process(job);
      } catch (e) {
        console.error(`Job ${job.id} failed`, e);
        this.store.setJobStatus(job.id, 'failed', (e as Error).message);
      } finally {
        this.current = undefined;
      }
    }
  }

  private async process(job: Job) {
    const settings = this.settings();
    if (job.mode === 'smtp' && !settings.smtpEnabled) throw new Error('Mailbox checks are turned off in Settings');
    this.store.setJobStatus(job.id, 'running');
    const items = this.store.pending(job.id);
    const ctrl = new AbortController();
    const cur = (this.current = { id: job.id, ctrl, started: Date.now(), done: 0, remaining: items.length });

    const queues = new Map<string, Item[]>();
    for (const it of items) {
      const d = it.email.slice(it.email.lastIndexOf('@') + 1);
      const q = queues.get(d);
      if (q) q.push(it); else queues.set(d, [it]);
    }
    const active = new Map<string, number>();
    const perDomain = job.mode === 'smtp' ? 1 : settings.perDomainConcurrency;
    const workers = Math.min(items.length, job.mode === 'smtp' ? Math.min(settings.concurrency, 10) : settings.concurrency);
    let waiters: (() => void)[] = [];
    const wake = () => { const w = waiters; waiters = []; w.forEach((f) => f()); };
    ctrl.signal.addEventListener('abort', wake);

    const take = (): [string, Item] | null => {
      for (const [d, q] of queues) {
        const n = active.get(d) ?? 0;
        if (n >= perDomain) continue;
        const it = q.pop()!;
        queues.delete(d);
        if (q.length) queues.set(d, q); // rotate to the back for fairness
        active.set(d, n + 1);
        return [d, it];
      }
      return null;
    };

    const worker = async () => {
      while (!ctrl.signal.aborted && queues.size) {
        const next = take();
        if (!next) { await new Promise<void>((r) => waiters.push(r)); continue; }
        const [d, it] = next;
        try {
          const res = await this.engine.verify(it.original, { mode: job.mode, settings: { ...settings, ...this.live() }, signal: ctrl.signal });
          if (ctrl.signal.aborted) return;
          this.store.saveResult(job.id, { ...res, email: it.email });
          cur.done++;
          cur.remaining--;
        } catch (e) {
          if (ctrl.signal.aborted) return;
          ctrl.abort();
          throw e;
        } finally {
          active.set(d, active.get(d)! - 1);
          wake();
        }
      }
    };
    const settled = await Promise.allSettled(Array.from({ length: workers }, worker));
    const err = settled.find((s): s is PromiseRejectedResult => s.status === 'rejected');
    if (err) throw err.reason;
    if (!ctrl.signal.aborted) this.store.setJobStatus(job.id, 'completed');
  }

  /** Rate limits changed in Settings apply to a running job. */
  private live() {
    const { smtpPerMinute, smtpPerProviderPerMinute } = this.settings();
    return { smtpPerMinute, smtpPerProviderPerMinute };
  }

  withEta(job: Job): Job {
    if (job.status !== 'running' && job.status !== 'queued') return job;
    const cur = this.current?.id === job.id ? this.current : undefined;
    const remaining = cur?.remaining ?? this.store.pendingCount(job.id);
    if (job.mode === 'smtp') return { ...job, etaSeconds: Math.ceil((remaining / this.settings().smtpPerMinute) * 60) };
    if (cur && cur.done >= 20) return { ...job, etaSeconds: Math.ceil(((Date.now() - cur.started) / cur.done) * remaining / 1000) };
    return job;
  }

  cancel(id: number) {
    if (this.current?.id === id) this.current.ctrl.abort();
    this.store.setJobStatus(id, 'cancelled');
  }

  /** Leaves the running job marked as running so it resumes on the next start. */
  async stop() {
    this.stopped = true;
    this.current?.ctrl.abort();
    await this.loop;
  }
}

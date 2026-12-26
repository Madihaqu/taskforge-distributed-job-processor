import os from 'os';
import {
  claimNextEligibleJob,
  hasActiveWork,
  incrementWorkerStats,
  markJobFailedOrRetry,
  markJobSucceeded,
  recoverExpiredLeases,
  renewJobLease,
  upsertWorkerHeartbeat,
} from '../db/queries.ts';
import { executeTaskHandler } from './handlers.ts';

const WORKER_COUNT = 3;
const LEASE_DURATION_MS = 10_000;
const HEARTBEAT_INTERVAL_MS = 3_500;
const ACTIVE_POLL_INTERVAL_MS = 900;
const IDLE_ACTIVITY_WINDOW_MS = 90_000;

interface ManagedWorker {
  id: string;
  slot: number;
  hostname: string;
  crashed: boolean;
  stopped: boolean;
  busy: boolean;
  activeJobId: string | null;
  abortController: AbortController | null;
}

class TaskForgeWorkerEngine {
  private workers: ManagedWorker[] = [];
  private running = false;
  private loopTimer: NodeJS.Timeout | null = null;
  private lastActivityAt = Date.now();
  private tickInProgress = false;

  constructor() {
    const hostname = os.hostname() || 'taskforge-node';
    for (let i = 1; i <= WORKER_COUNT; i++) {
      this.workers.push({
        id: `worker-node-${i}`,
        slot: i,
        hostname,
        crashed: false,
        stopped: false,
        busy: false,
        activeJobId: null,
        abortController: null,
      });
    }
  }

  public markActivity(): void {
    this.lastActivityAt = Date.now();
    if (this.running) {
      this.scheduleNextTick(150);
    }
  }

  public start(): void {
    if (this.running) return;
    this.running = true;
    // Do NOT probe the DB immediately at module import time; let the server finish listening first.
    this.scheduleNextTick(2500);
  }

  public stop(): void {
    this.running = false;
    if (this.loopTimer) {
      clearTimeout(this.loopTimer);
      this.loopTimer = null;
    }
    for (const w of this.workers) {
      w.abortController?.abort();
    }
  }

  private scheduleNextTick(delayMs: number): void {
    if (!this.running) return;
    if (this.loopTimer) {
      clearTimeout(this.loopTimer);
    }
    this.loopTimer = setTimeout(() => {
      void this.tick();
    }, delayMs);
  }

  public async simulateCrash(workerId: string): Promise<boolean> {
    const worker = this.workers.find((w) => w.id === workerId);
    if (!worker) return false;
    worker.crashed = true;
    worker.abortController?.abort();
    worker.abortController = null;
    worker.busy = false;
    worker.activeJobId = null;
    await upsertWorkerHeartbeat(worker.id, worker.hostname, worker.slot, 'CRASHED', null);
    this.markActivity();
    return true;
  }

  public async restartWorker(workerId: string): Promise<boolean> {
    const worker = this.workers.find((w) => w.id === workerId);
    if (!worker) return false;
    worker.crashed = false;
    worker.stopped = false;
    worker.busy = false;
    worker.activeJobId = null;
    await upsertWorkerHeartbeat(worker.id, worker.hostname, worker.slot, 'IDLE', null);
    this.markActivity();
    return true;
  }

  public async pauseWorker(workerId: string): Promise<boolean> {
    const worker = this.workers.find((w) => w.id === workerId);
    if (!worker) return false;
    worker.stopped = true;
    await upsertWorkerHeartbeat(
      worker.id,
      worker.hostname,
      worker.slot,
      'STOPPED',
      worker.activeJobId,
    );
    return true;
  }

  public async runRecoverySweepNow(): Promise<number> {
    this.markActivity();
    return recoverExpiredLeases();
  }

  public async ensureWorkersRegistered(): Promise<void> {
    await Promise.all(
      this.workers.map((w) =>
        upsertWorkerHeartbeat(
          w.id,
          w.hostname,
          w.slot,
          w.crashed ? 'CRASHED' : w.stopped ? 'STOPPED' : w.busy ? 'BUSY' : 'IDLE',
          w.activeJobId,
        ),
      ),
    );
  }

  private async tick(): Promise<void> {
    if (!this.running || this.tickInProgress) return;
    this.tickInProgress = true;

    try {
      const recentlyActive = Date.now() - this.lastActivityAt < IDLE_ACTIVITY_WINDOW_MS;
      if (!recentlyActive) {
        // Quietly pause polling when idle so Cloud SQL can scale to zero gracefully.
        this.scheduleNextTick(15_000);
        return;
      }

      const workExists = await hasActiveWork();
      await this.ensureWorkersRegistered();
      await recoverExpiredLeases();

      if (workExists) {
        // Dispatch all idle, healthy workers concurrently to race on PostgreSQL SKIP LOCKED.
        const idleWorkers = this.workers.filter((w) => !w.crashed && !w.stopped && !w.busy);
        for (const worker of idleWorkers) {
          void this.executeWorkerLoopStep(worker);
        }
        this.scheduleNextTick(ACTIVE_POLL_INTERVAL_MS);
      } else {
        this.scheduleNextTick(4_000);
      }
    } catch (error) {
      console.error('Worker scheduler tick encountered an error:', error);
      // Bounded backoff on unexpected error — never tight reconnect loops.
      this.scheduleNextTick(10_000);
    } finally {
      this.tickInProgress = false;
    }
  }

  private async executeWorkerLoopStep(worker: ManagedWorker): Promise<void> {
    if (worker.busy || worker.crashed || worker.stopped) return;
    worker.busy = true;

    const claimed = await claimNextEligibleJob(worker.id, LEASE_DURATION_MS);
    if (!claimed) {
      worker.busy = false;
      return;
    }

    const { job, attemptId, attemptNumber } = claimed;
    worker.activeJobId = job.id;
    const abortController = new AbortController();
    worker.abortController = abortController;
    const startedMs = Date.now();

    const heartbeatTimer = setInterval(() => {
      if (worker.crashed || abortController.signal.aborted) {
        clearInterval(heartbeatTimer);
        return;
      }
      void renewJobLease(job.id, worker.id, LEASE_DURATION_MS);
      void upsertWorkerHeartbeat(worker.id, worker.hostname, worker.slot, 'BUSY', job.id);
    }, HEARTBEAT_INTERVAL_MS);

    try {
      const output = await executeTaskHandler(job.jobType, job, {
        signal: abortController.signal,
        workerId: worker.id,
        attemptNumber,
      });

      if (worker.crashed) {
        // Simulate worker dying before acknowledging completion; lease will expire and be recovered.
        return;
      }

      const durationMs = Math.max(1, Date.now() - startedMs);
      await markJobSucceeded(job.id, attemptId, worker.id, output.result, durationMs, output.logs);
      await incrementWorkerStats(worker.id, true);
    } catch (err: unknown) {
      if (worker.crashed) {
        // Intentional crash simulation: leave lease dangling in RUNNING so the lease recovery
        // sweep detects expiration and safely reassigns the abandoned job to another worker!
        return;
      }
      const message = err instanceof Error ? err.message : 'Unexpected task execution error';
      const durationMs = Math.max(1, Date.now() - startedMs);
      await markJobFailedOrRetry(
        job.id,
        attemptId,
        worker.id,
        message,
        durationMs,
        attemptNumber,
        job.maxRetries,
        job.backoffBaseMs,
      );
      await incrementWorkerStats(worker.id, false);
    } finally {
      clearInterval(heartbeatTimer);
      worker.abortController = null;
      worker.activeJobId = null;
      worker.busy = false;
      this.markActivity();
    }
  }
}

export const workerEngine = new TaskForgeWorkerEngine();

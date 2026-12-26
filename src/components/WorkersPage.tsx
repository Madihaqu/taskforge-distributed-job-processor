import { useCallback, useEffect, useState } from 'react';
import { Pause, Play, RefreshCw, ShieldAlert, Zap } from 'lucide-react';
import { api } from '../lib/api.ts';
import type { UserRole, WorkerRecord } from '../shared/types.ts';
import { WorkerStateLabel, formatRelativeTime } from './StatusText.tsx';

interface WorkersPageProps {
  userRole: UserRole;
  onSelectJob: (jobId: string) => void;
  refreshSignal: number;
}

export function WorkersPage({ userRole, onSelectJob, refreshSignal }: WorkersPageProps) {
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await api.listWorkers();
      setWorkers(data);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load workers.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleCrash = async (workerId: string) => {
    setBusyId(workerId);
    setNotice(null);
    try {
      await api.crashWorker(workerId);
      setNotice(
        `Simulated crash on ${workerId}. Any in-flight job lease will expire after 10s and be recovered safely by a healthy worker.`,
      );
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Crash simulation failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRestart = async (workerId: string) => {
    setBusyId(workerId);
    setNotice(null);
    try {
      await api.restartWorker(workerId);
      setNotice(`Worker ${workerId} restarted and returned to IDLE pool.`);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Restart failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePause = async (workerId: string) => {
    setBusyId(workerId);
    setNotice(null);
    try {
      await api.pauseWorker(workerId);
      setNotice(`Worker ${workerId} paused.`);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Pause failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handleRecoverSweep = async () => {
    setBusyId('sweep');
    setNotice(null);
    try {
      const recovered = await api.recoverLeases();
      setNotice(
        recovered > 0
          ? `Lease recovery sweep reclaimed ${recovered} abandoned ${recovered === 1 ? 'job' : 'jobs'}.`
          : 'Lease recovery sweep completed. No expired leases detected.',
      );
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Recovery sweep failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Worker Monitoring
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Inspect active worker heartbeats, lease ownership, and simulate worker failures to verify recovery.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
          {userRole === 'ADMIN' && (
            <button
              type="button"
              disabled={busyId === 'sweep'}
              onClick={() => void handleRecoverSweep()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer"
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              Run Lease Recovery Sweep
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50 dark:bg-blue-950/30 text-xs text-blue-800 dark:text-blue-200">
          {notice}
        </div>
      )}
      {error && (
        <div className="p-3.5 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <div className="grid md:grid-cols-3 gap-5">
        {loading && workers.length === 0
          ? Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="h-52 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
              />
            ))
          : workers.map((worker) => (
              <div
                key={worker.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
                        {worker.id}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        Slot #{worker.concurrencySlot} · {worker.hostname}
                      </p>
                    </div>
                    <WorkerStateLabel state={worker.state} />
                  </div>

                  <dl className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Processed</dt>
                      <dd className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {worker.jobsProcessed}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Failed</dt>
                      <dd className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {worker.jobsFailed}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-500 dark:text-slate-400">Last Heartbeat</dt>
                      <dd className="font-mono tabular-nums text-slate-700 dark:text-slate-300 mt-0.5">
                        {formatRelativeTime(worker.lastHeartbeatAt)}
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-slate-500 dark:text-slate-400">Active Job</dt>
                      <dd className="mt-0.5 truncate">
                        {worker.activeJobId ? (
                          <button
                            type="button"
                            onClick={() => onSelectJob(worker.activeJobId!)}
                            className="font-mono text-blue-600 dark:text-blue-400 hover:underline cursor-pointer truncate max-w-full"
                          >
                            {worker.activeJobName || worker.activeJobId.slice(0, 8)}
                          </button>
                        ) : (
                          <span className="text-slate-400">Idle</span>
                        )}
                      </dd>
                    </div>
                  </dl>
                </div>

                {userRole === 'ADMIN' && (
                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                    {worker.state === 'CRASHED' || worker.state === 'STOPPED' ? (
                      <button
                        type="button"
                        disabled={busyId === worker.id}
                        onClick={() => void handleRestart(worker.id)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Restart Worker
                      </button>
                    ) : (
                      <>
                        <button
                          type="button"
                          disabled={busyId === worker.id}
                          onClick={() => void handlePause(worker.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          Pause
                        </button>
                        <button
                          type="button"
                          disabled={busyId === worker.id}
                          onClick={() => void handleCrash(worker.id)}
                          className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 disabled:opacity-50 cursor-pointer"
                        >
                          <Zap className="w-3.5 h-3.5" />
                          Simulate Crash
                        </button>
                      </>
                    )}
                  </div>
                )}
              </div>
            ))}
      </div>

      {/* Lease & Recovery Explanation */}
      <div className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid md:grid-cols-2 gap-6">
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2">
            How Lease-Based Recovery Works
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Every claimed job receives a 10-second execution lease stored in PostgreSQL (<code className="font-mono">lease_owner</code> and <code className="font-mono">lease_expires_at</code>). Healthy workers renew their lease every 3.5 seconds. If a worker crashes mid-execution, its heartbeats stop. Once the lease expires, the recovery sweep transitions the abandoned job back to <code className="font-mono">PENDING</code> (or <code className="font-mono">FAILED</code>/DLQ if retries are exhausted) and marks the old attempt <code className="font-mono">LEASE_EXPIRED</code>.
          </p>
        </div>
        <div>
          <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-2">
            At-Least-Once vs. Exactly-Once Guarantees
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            TaskForge guarantees <strong>at-least-once execution</strong> combined with <strong>lease fencing guards</strong> (<code className="font-mono">WHERE status = &apos;RUNNING&apos; AND lease_owner = workerId</code>) so a stalled zombie worker cannot overwrite a newer worker&apos;s result. Because external side effects cannot be rolled back atomically with PostgreSQL commits, TaskForge does not claim magical exactly-once delivery — handlers should be idempotent.
          </p>
        </div>
      </div>
    </div>
  );
}

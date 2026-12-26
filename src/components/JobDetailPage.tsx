import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Ban, RefreshCw, RotateCcw } from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  JOB_TYPE_LABELS,
  type JobAttemptRecord,
  type JobLogRecord,
  type JobRecord,
  type UserRole,
} from '../shared/types.ts';
import {
  JobStatusLabel,
  LogLevelLabel,
  PriorityLabel,
  formatDuration,
  formatRelativeTime,
} from './StatusText.tsx';

interface JobDetailPageProps {
  jobId: string;
  userRole: UserRole;
  onBack: () => void;
  refreshSignal: number;
}

export function JobDetailPage({ jobId, userRole, onBack, refreshSignal }: JobDetailPageProps) {
  const [job, setJob] = useState<JobRecord | null>(null);
  const [attempts, setAttempts] = useState<JobAttemptRecord[]>([]);
  const [logs, setLogs] = useState<JobLogRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const data = await api.getJobDetails(jobId);
      setJob(data.job);
      setAttempts(data.attempts);
      setLogs(data.logs);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load job details.');
    } finally {
      setLoading(false);
    }
  }, [jobId]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const handleCancel = async () => {
    setBusy(true);
    try {
      await api.cancelJob(jobId);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Cancel failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRequeue = async () => {
    setBusy(true);
    try {
      await api.requeueJob(jobId);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Requeue failed.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !job) {
    return (
      <div className="space-y-4">
        <div className="h-10 w-64 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
        <div className="h-48 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (!job) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Jobs
        </button>
        <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-rose-700 dark:text-rose-400">
          {error || 'Job not found.'}
        </div>
      </div>
    );
  }

  const canCancel =
    job.status === 'PENDING' || job.status === 'SCHEDULED' || job.status === 'RETRYING';
  const canRequeue =
    userRole === 'ADMIN' && (job.status === 'FAILED' || job.status === 'CANCELLED');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white mb-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to Jobs
          </button>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {job.name}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {job.description || JOB_TYPE_LABELS[job.jobType]}
          </p>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
            <JobStatusLabel status={job.status} />
            <span aria-hidden="true">·</span>
            <PriorityLabel priority={job.priority} />
            <span aria-hidden="true">·</span>
            <span>{JOB_TYPE_LABELS[job.jobType]}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">{job.id}</span>
          </div>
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
          {canCancel && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 hover:bg-rose-100 cursor-pointer"
            >
              <Ban className="w-3.5 h-3.5" />
              Cancel Job
            </button>
          )}
          {canRequeue && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRequeue()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Requeue
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {job.lastError && (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50/70 dark:bg-rose-950/25">
          <p className="text-xs font-semibold text-rose-800 dark:text-rose-300">
            Latest Recorded Error {job.inDeadLetterQueue ? '· Moved to Dead Letter Queue' : ''}
          </p>
          <p className="font-mono text-xs text-rose-700 dark:text-rose-400 mt-1 break-words">
            {job.lastError}
          </p>
        </div>
      )}

      {/* Key Execution Metadata Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Attempts</p>
          <p className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
            {job.attemptCount} / {job.maxRetries + 1}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Duration</p>
          <p className="font-mono text-lg font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
            {formatDuration(job.executionDurationMs)}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Lease Owner</p>
          <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white mt-1 truncate">
            {job.leaseOwner ?? 'None'}
          </p>
        </div>
        <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
          <p className="text-xs text-slate-500 dark:text-slate-400">Idempotency Key</p>
          <p className="font-mono text-sm font-semibold text-slate-900 dark:text-white mt-1 truncate">
            {job.idempotencyKey ?? 'None'}
          </p>
        </div>
      </div>

      {/* Timestamps Summary */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
        <div>
          <p className="text-slate-500 dark:text-slate-400">Submitted</p>
          <p className="font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
            {new Date(job.createdAt).toLocaleString()}
          </p>
        </div>
        <div>
          <p className="text-slate-500 dark:text-slate-400">Scheduled For</p>
          <p className="font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
            {new Date(job.scheduledAt).toLocaleString()}
          </p>
        </div>
        <div>
          <p className="text-slate-500 dark:text-slate-400">Started</p>
          <p className="font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
            {job.startedAt ? new Date(job.startedAt).toLocaleString() : '—'}
          </p>
        </div>
        <div>
          <p className="text-slate-500 dark:text-slate-400">
            {job.status === 'RETRYING' ? 'Next Retry' : 'Completed'}
          </p>
          <p className="font-mono tabular-nums text-slate-800 dark:text-slate-200 mt-0.5">
            {job.status === 'RETRYING' && job.nextRetryAt
              ? `${formatRelativeTime(job.nextRetryAt)} (${new Date(job.nextRetryAt).toLocaleTimeString()})`
              : job.completedAt
                ? new Date(job.completedAt).toLocaleString()
                : '—'}
          </p>
        </div>
      </div>

      {/* Payload & Result JSON */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Input Payload
          </h2>
          <pre className="font-mono text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 overflow-x-auto max-h-60">
            {JSON.stringify(job.payload, null, 2)}
          </pre>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Execution Result
          </h2>
          <pre className="font-mono text-xs text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-3.5 overflow-x-auto max-h-60">
            {job.result ? JSON.stringify(job.result, null, 2) : '// Awaiting successful execution'}
          </pre>
        </div>
      </div>

      {/* Attempt History */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Execution Attempts ({attempts.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-5">Attempt</th>
                <th className="py-2.5 px-3">Worker</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Duration</th>
                <th className="py-2.5 px-5">Error / Outcome</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
              {attempts.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-6 px-5 text-slate-500 dark:text-slate-400">
                    No worker has claimed this job yet.
                  </td>
                </tr>
              ) : (
                attempts.map((a) => (
                  <tr key={a.id}>
                    <td className="py-2.5 px-5 font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      #{a.attemptNumber}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-400">
                      {a.workerId}
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-800 dark:text-slate-200">
                      {a.status}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      {formatDuration(a.durationMs)}
                    </td>
                    <td className="py-2.5 px-5 text-slate-600 dark:text-slate-400 max-w-md truncate">
                      {a.errorMessage || (a.outputSummary ? 'Result persisted' : 'In progress')}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Execution Timeline */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Execution Timeline ({logs.length})
          </h2>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-96 overflow-y-auto">
          {logs.map((log) => (
            <div key={log.id} className="px-5 py-3 flex items-start gap-4 text-xs">
              <span className="font-mono tabular-nums text-slate-400 shrink-0 w-20">
                {new Date(log.createdAt).toLocaleTimeString()}
              </span>
              <span className="w-12 shrink-0">
                <LogLevelLabel level={log.level} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-slate-800 dark:text-slate-200 break-words">{log.message}</p>
                {log.workerId && (
                  <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {log.workerId}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

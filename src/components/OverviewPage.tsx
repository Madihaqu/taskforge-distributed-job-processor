import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowUpRight, Play, Plus, RefreshCw } from 'lucide-react';
import type { DashboardMetrics, JobStatus, UserRole } from '../shared/types.ts';
import { JobStatusLabel, PriorityLabel, WorkerStateLabel, formatDuration, formatRelativeTime } from './StatusText.tsx';

interface OverviewPageProps {
  metrics: DashboardMetrics | null;
  loading: boolean;
  userRole: UserRole;
  runningBatch: boolean;
  onRunBatch: (mode: 'concurrency' | 'mixed') => void;
  onNavigateCreate: () => void;
  onNavigateJobs: (status?: JobStatus) => void;
  onNavigateDlq: () => void;
  onNavigateWorkers: () => void;
  onSelectJob: (jobId: string) => void;
  onRefresh: () => void;
}

const STATUS_COLORS: Record<JobStatus, string> = {
  SUCCEEDED: '#10b981',
  RUNNING: '#2563eb',
  PENDING: '#64748b',
  SCHEDULED: '#6366f1',
  RETRYING: '#d97706',
  FAILED: '#e11d48',
  CANCELLED: '#94a3b8',
};

export function OverviewPage({
  metrics,
  loading,
  userRole,
  runningBatch,
  onRunBatch,
  onNavigateCreate,
  onNavigateJobs,
  onNavigateDlq,
  onNavigateWorkers,
  onSelectJob,
  onRefresh,
}: OverviewPageProps) {
  if (loading && !metrics) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (!metrics) {
    return (
      <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">Unable to load database metrics right now.</p>
        <button
          type="button"
          onClick={onRefresh}
          className="mt-4 px-4 py-2 text-xs font-semibold bg-blue-600 text-white rounded-lg hover:bg-blue-700 cursor-pointer"
        >
          Retry
        </button>
      </div>
    );
  }

  const isEmpty = metrics.totalJobs === 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Overview
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Live queue depth, worker concurrency, and PostgreSQL execution outcomes.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {userRole === 'ADMIN' && (
            <>
              <button
                type="button"
                disabled={runningBatch}
                onClick={() => onRunBatch('concurrency')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                {runningBatch ? 'Submitting...' : 'Run Concurrency Batch'}
              </button>
              <button
                type="button"
                disabled={runningBatch}
                onClick={() => onRunBatch('mixed')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Run Retry &amp; DLQ Demo
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onNavigateCreate}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Submit Job
          </button>
        </div>
      </div>

      {/* Primary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigateJobs()}
          className="text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Jobs</p>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.totalJobs}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {metrics.succeededJobs} succeeded · {metrics.successRate}% rate
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigateJobs('PENDING')}
          className="text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Queue Depth</p>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.queueDepth}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {metrics.pendingJobs} pending · {metrics.runningJobs} running
          </p>
        </button>

        <button
          type="button"
          onClick={onNavigateDlq}
          className="text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Failed / DLQ</p>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.dlqCount}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {metrics.totalRetries} retries · {metrics.leaseRecoveryCount} recoveries
          </p>
        </button>

        <button
          type="button"
          onClick={onNavigateWorkers}
          className="text-left p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700 transition-colors cursor-pointer"
        >
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Workers</p>
          <p className="font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white mt-1">
            {metrics.activeWorkers}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 tabular-nums">
            {metrics.busyWorkers} busy · avg {formatDuration(metrics.avgExecutionMs)}
          </p>
        </button>
      </div>

      {isEmpty ? (
        <div className="p-10 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-center">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            No jobs recorded in PostgreSQL yet
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-lg mx-auto mt-2">
            TaskForge displays strictly real database-backed metrics. Submit your first background job or launch a mixed-priority batch to watch concurrent workers claim and execute tasks live.
          </p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {userRole === 'ADMIN' && (
              <button
                type="button"
                disabled={runningBatch}
                onClick={() => onRunBatch('mixed')}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                Launch Mixed Fault-Tolerance Batch
              </button>
            )}
            <button
              type="button"
              onClick={onNavigateCreate}
              className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              Create Custom Job
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="grid lg:grid-cols-12 gap-6">
            {/* Status Distribution Chart */}
            <div className="lg:col-span-7 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Job Status Distribution
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Current counts across all persisted PostgreSQL rows
                  </p>
                </div>
                <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                  n={metrics.totalJobs}
                </span>
              </div>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={metrics.statusBreakdown}
                    margin={{ top: 8, right: 8, left: -20, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.2)" vertical={false} />
                    <XAxis
                      dataKey="status"
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#64748b' }}
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(148,163,184,0.08)' }}
                      contentStyle={{
                        backgroundColor: 'var(--tw-bg-opacity, #0f172a)',
                        border: '1px solid #334155',
                        borderRadius: '8px',
                        color: '#f8fafc',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" radius={[5, 5, 0, 0]}>
                      {metrics.statusBreakdown.map((entry) => (
                        <Cell key={entry.status} fill={STATUS_COLORS[entry.status]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Outcomes by Job Type */}
            <div className="lg:col-span-5 p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                    Outcomes by Handler
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Succeeded, failed, and active jobs per type
                  </p>
                </div>
              </div>
              <div className="space-y-4 mt-2">
                {metrics.typeBreakdown.map((item) => {
                  const total = Math.max(1, item.succeeded + item.failed + item.active);
                  const okPct = Math.round((item.succeeded / total) * 100);
                  const failPct = Math.round((item.failed / total) * 100);
                  const activePct = Math.max(0, 100 - okPct - failPct);
                  return (
                    <div key={item.jobType}>
                      <div className="flex items-center justify-between text-xs mb-1.5">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {item.label}
                        </span>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {item.succeeded} ok · {item.failed} fail · {item.active} open
                        </span>
                      </div>
                      <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden flex">
                        <div className="bg-emerald-500 h-full" style={{ width: `${okPct}%` }} />
                        <div className="bg-blue-500 h-full" style={{ width: `${activePct}%` }} />
                        <div className="bg-rose-500 h-full" style={{ width: `${failPct}%` }} />
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 pt-4 border-t border-slate-200 dark:border-slate-800">
                <h3 className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-2">
                  Queued by Priority
                </h3>
                <div className="grid grid-cols-3 gap-3 text-center">
                  {metrics.priorityQueue.map((p) => (
                    <div key={p.priority} className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                      <PriorityLabel priority={p.priority} />
                      <p className="font-mono text-base font-semibold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {p.count}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Worker Snapshot + Recent Jobs */}
          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Worker Pool
                </h2>
                <button
                  type="button"
                  onClick={onNavigateWorkers}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Monitor
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {metrics.workers.length === 0 ? (
                  <p className="p-5 text-xs text-slate-500 dark:text-slate-400">
                    Workers register on first poll cycle.
                  </p>
                ) : (
                  metrics.workers.map((worker) => (
                    <div key={worker.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {worker.id}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                          {worker.jobsProcessed} ok · {worker.jobsFailed} fail · {formatRelativeTime(worker.lastHeartbeatAt)}
                        </p>
                      </div>
                      <WorkerStateLabel state={worker.state} />
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Recent Execution Activity
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigateJobs()}
                  className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  All Jobs
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-5">Job</th>
                      <th className="py-2.5 px-3">Priority</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Attempts</th>
                      <th className="py-2.5 px-5 text-right">Duration</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {metrics.recentJobs.map((job) => (
                      <tr
                        key={job.id}
                        onClick={() => onSelectJob(job.id)}
                        className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                      >
                        <td className="py-2.5 px-5 min-w-[200px]">
                          <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate max-w-[280px]">
                            {job.name}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                            {formatRelativeTime(job.updatedAt)}
                            {job.leaseOwner ? ` · ${job.leaseOwner}` : ''}
                          </p>
                        </td>
                        <td className="py-2.5 px-3">
                          <PriorityLabel priority={job.priority} />
                        </td>
                        <td className="py-2.5 px-3">
                          <JobStatusLabel status={job.status} />
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                          {job.attemptCount}/{job.maxRetries + 1}
                        </td>
                        <td className="py-2.5 px-5 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                          {formatDuration(job.executionDurationMs)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

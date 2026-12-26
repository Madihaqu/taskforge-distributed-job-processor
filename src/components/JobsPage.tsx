import { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  JOB_TYPE_LABELS,
  type JobPriority,
  type JobRecord,
  type JobStatus,
  type JobType,
  type UserRole,
} from '../shared/types.ts';
import { JobStatusLabel, PriorityLabel, formatDuration, formatRelativeTime } from './StatusText.tsx';

interface JobsPageProps {
  dlqMode?: boolean;
  initialStatus?: JobStatus | '';
  userRole: UserRole;
  onSelectJob: (jobId: string) => void;
  onNavigateCreate: () => void;
  refreshSignal: number;
}

const STATUS_TABS: Array<{ value: JobStatus | ''; label: string }> = [
  { value: '', label: 'All' },
  { value: 'PENDING', label: 'Pending' },
  { value: 'SCHEDULED', label: 'Scheduled' },
  { value: 'RUNNING', label: 'Running' },
  { value: 'RETRYING', label: 'Retrying' },
  { value: 'SUCCEEDED', label: 'Succeeded' },
  { value: 'FAILED', label: 'Failed' },
  { value: 'CANCELLED', label: 'Cancelled' },
];

export function JobsPage({
  dlqMode = false,
  initialStatus = '',
  userRole,
  onSelectJob,
  onNavigateCreate,
  refreshSignal,
}: JobsPageProps) {
  const [items, setItems] = useState<JobRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState<JobStatus | ''>(dlqMode ? '' : initialStatus);
  const [priority, setPriority] = useState<JobPriority | ''>('');
  const [jobType, setJobType] = useState<JobType | ''>('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'priority' | 'scheduledAt' | 'status' | 'duration'>('createdAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    if (!dlqMode && initialStatus !== undefined) {
      setStatus(initialStatus);
      setPage(1);
    }
  }, [dlqMode, initialStatus]);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await api.listJobs({
        search: debouncedSearch || undefined,
        status: dlqMode ? undefined : status,
        priority,
        jobType,
        dlqOnly: dlqMode,
        page,
        pageSize: 15,
        sortBy,
        sortDir,
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch jobs.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, dlqMode, jobType, page, priority, sortBy, sortDir, status]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  const toggleSort = (field: typeof sortBy) => {
    if (sortBy === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'priority' ? 'desc' : 'asc');
    }
    setPage(1);
  };

  const handleCancel = async (e: React.MouseEvent, jobId: string) => {
    e.stopPropagation();
    setActionBusyId(jobId);
    try {
      await api.cancelJob(jobId);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to cancel job.');
    } finally {
      setActionBusyId(null);
    }
  };

  const handleRequeue = async (e: React.MouseEvent, jobId: string) => {
    e.stopPropagation();
    setActionBusyId(jobId);
    try {
      await api.requeueJob(jobId);
      await load();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to requeue job.');
    } finally {
      setActionBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {dlqMode ? 'Dead Letter Queue' : 'All Jobs'}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            {dlqMode
              ? 'Jobs that exhausted their retry budget. Inspect root errors or requeue eligible items.'
              : 'Search, filter, sort, and inspect every persisted background job.'}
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
          {!dlqMode && (
            <button
              type="button"
              onClick={onNavigateCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Submit Job
            </button>
          )}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="space-y-3">
        {!dlqMode && (
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg w-fit">
            {STATUS_TABS.map((tab) => (
              <button
                key={tab.value || 'ALL'}
                type="button"
                onClick={() => {
                  setStatus(tab.value);
                  setPage(1);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  status === tab.value
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, idempotency key, worker..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <select
            value={priority}
            onChange={(e) => {
              setPriority(e.target.value as JobPriority | '');
              setPage(1);
            }}
            aria-label="Filter by priority"
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <option value="">All Priorities</option>
            <option value="HIGH">High</option>
            <option value="NORMAL">Normal</option>
            <option value="LOW">Low</option>
          </select>

          <select
            value={jobType}
            onChange={(e) => {
              setJobType(e.target.value as JobType | '');
              setPage(1);
            }}
            aria-label="Filter by job type"
            className="px-3 py-2 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <option value="">All Handlers</option>
            {(Object.keys(JOB_TYPE_LABELS) as JobType[]).map((t) => (
              <option key={t} value={t}>
                {JOB_TYPE_LABELS[t]}
              </option>
            ))}
          </select>

          <span className="text-xs text-slate-500 dark:text-slate-400 ml-auto tabular-nums">
            {total} {total === 1 ? 'record' : 'records'}
          </span>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Jobs Data Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-5">Job</th>
                <th className="py-3 px-3">Handler</th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('priority')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Priority
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Status
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3 text-right">Attempts</th>
                <th className="py-3 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => toggleSort('duration')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Duration
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('scheduledAt')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    Scheduled
                    <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3 px-5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {loading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={8} className="py-3.5 px-5">
                      <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded animate-pulse" />
                    </td>
                  </tr>
                ))
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 px-5 text-center">
                    <p className="text-sm font-medium text-slate-900 dark:text-white">
                      {dlqMode ? 'Dead Letter Queue is empty' : 'No matching jobs found'}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {dlqMode
                        ? 'Jobs that exhaust all retries will appear here for inspection and requeue.'
                        : 'Try clearing active filters or submit a new background job.'}
                    </p>
                  </td>
                </tr>
              ) : (
                items.map((job) => {
                  const canCancel =
                    job.status === 'PENDING' ||
                    job.status === 'SCHEDULED' ||
                    job.status === 'RETRYING';
                  const canRequeue =
                    userRole === 'ADMIN' &&
                    (job.status === 'FAILED' || job.status === 'CANCELLED');

                  return (
                    <tr
                      key={job.id}
                      onClick={() => onSelectJob(job.id)}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors cursor-pointer"
                    >
                      <td className="py-3 px-5 min-w-[220px]">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate max-w-[260px]">
                          {job.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate max-w-[260px]">
                          <span className="font-mono">{job.id.slice(0, 8)}</span>
                          {job.idempotencyKey ? ` · key:${job.idempotencyKey.slice(0, 14)}` : ''}
                          {dlqMode && job.lastError ? ` · ${job.lastError}` : ''}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {JOB_TYPE_LABELS[job.jobType]}
                      </td>
                      <td className="py-3 px-3">
                        <PriorityLabel priority={job.priority} />
                      </td>
                      <td className="py-3 px-3">
                        <JobStatusLabel status={job.status} />
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        {job.attemptCount}/{job.maxRetries + 1}
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums text-slate-600 dark:text-slate-400">
                        {formatDuration(job.executionDurationMs)}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap tabular-nums">
                        {formatRelativeTime(job.scheduledAt)}
                      </td>
                      <td className="py-3 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {canCancel && (
                            <button
                              type="button"
                              disabled={actionBusyId === job.id}
                              onClick={(e) => void handleCancel(e, job.id)}
                              className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 disabled:opacity-50 cursor-pointer"
                            >
                              Cancel
                            </button>
                          )}
                          {canRequeue && (
                            <button
                              type="button"
                              disabled={actionBusyId === job.id}
                              onClick={(e) => void handleRequeue(e, job.id)}
                              className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50 cursor-pointer"
                            >
                              Requeue
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectJob(job.id);
                            }}
                            className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                          >
                            Inspect
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="px-5 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
          <span className="tabular-nums">
            Page {page} of {totalPages}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

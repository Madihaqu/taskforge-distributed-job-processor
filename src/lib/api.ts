import { authFetch } from './firebase.ts';
import type {
  DashboardMetrics,
  JobAttemptRecord,
  JobLogRecord,
  JobPriority,
  JobRecord,
  JobStatus,
  JobType,
  LogLevel,
  PaginatedResponse,
  UserProfile,
  WorkerRecord,
} from '../shared/types.ts';

async function parseJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `Request failed with status ${res.status}`);
  }
  return data;
}

export const api = {
  async me(): Promise<UserProfile> {
    const res = await authFetch('/api/auth/me');
    const data = await parseJson<{ user: UserProfile }>(res);
    return data.user;
  },

  async getMetrics(): Promise<DashboardMetrics> {
    const res = await authFetch('/api/metrics');
    return parseJson<DashboardMetrics>(res);
  },

  async listJobs(params: {
    search?: string;
    status?: JobStatus | '';
    priority?: JobPriority | '';
    jobType?: JobType | '';
    dlqOnly?: boolean;
    page?: number;
    pageSize?: number;
    sortBy?: 'createdAt' | 'priority' | 'scheduledAt' | 'status' | 'duration';
    sortDir?: 'asc' | 'desc';
  }): Promise<PaginatedResponse<JobRecord>> {
    const qs = new URLSearchParams();
    if (params.search) qs.set('search', params.search);
    if (params.status) qs.set('status', params.status);
    if (params.priority) qs.set('priority', params.priority);
    if (params.jobType) qs.set('jobType', params.jobType);
    if (params.dlqOnly) qs.set('dlqOnly', 'true');
    if (params.page) qs.set('page', String(params.page));
    if (params.pageSize) qs.set('pageSize', String(params.pageSize));
    if (params.sortBy) qs.set('sortBy', params.sortBy);
    if (params.sortDir) qs.set('sortDir', params.sortDir);
    const res = await authFetch(`/api/jobs?${qs.toString()}`);
    return parseJson<PaginatedResponse<JobRecord>>(res);
  },

  async createJob(payload: {
    name: string;
    description: string;
    jobType: JobType;
    priority: JobPriority;
    maxRetries: number;
    backoffBaseMs: number;
    scheduledAt?: string | null;
    idempotencyKey?: string | null;
    payload: Record<string, unknown>;
  }): Promise<{ job: JobRecord; deduplicated: boolean }> {
    const res = await authFetch('/api/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return parseJson<{ job: JobRecord; deduplicated: boolean }>(res);
  },

  async runBatchDemo(mode: 'concurrency' | 'mixed'): Promise<{ jobs: JobRecord[]; count: number }> {
    const res = await authFetch('/api/jobs/batch-demo', {
      method: 'POST',
      body: JSON.stringify({ mode }),
    });
    return parseJson<{ jobs: JobRecord[]; count: number }>(res);
  },

  async getJobDetails(jobId: string): Promise<{
    job: JobRecord;
    attempts: JobAttemptRecord[];
    logs: JobLogRecord[];
  }> {
    const res = await authFetch(`/api/jobs/${encodeURIComponent(jobId)}`);
    return parseJson<{ job: JobRecord; attempts: JobAttemptRecord[]; logs: JobLogRecord[] }>(res);
  },

  async cancelJob(jobId: string): Promise<JobRecord> {
    const res = await authFetch(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
    const data = await parseJson<{ job: JobRecord }>(res);
    return data.job;
  },

  async requeueJob(jobId: string): Promise<JobRecord> {
    const res = await authFetch(`/api/jobs/${encodeURIComponent(jobId)}/requeue`, {
      method: 'POST',
    });
    const data = await parseJson<{ job: JobRecord }>(res);
    return data.job;
  },

  async listWorkers(): Promise<WorkerRecord[]> {
    const res = await authFetch('/api/workers');
    const data = await parseJson<{ workers: WorkerRecord[] }>(res);
    return data.workers;
  },

  async crashWorker(workerId: string): Promise<void> {
    const res = await authFetch(`/api/workers/${encodeURIComponent(workerId)}/crash`, {
      method: 'POST',
    });
    await parseJson(res);
  },

  async restartWorker(workerId: string): Promise<void> {
    const res = await authFetch(`/api/workers/${encodeURIComponent(workerId)}/restart`, {
      method: 'POST',
    });
    await parseJson(res);
  },

  async pauseWorker(workerId: string): Promise<void> {
    const res = await authFetch(`/api/workers/${encodeURIComponent(workerId)}/pause`, {
      method: 'POST',
    });
    await parseJson(res);
  },

  async recoverLeases(): Promise<number> {
    const res = await authFetch('/api/workers/recover-leases', {
      method: 'POST',
    });
    const data = await parseJson<{ recoveredCount: number }>(res);
    return data.recoveredCount;
  },

  async listHistory(level?: LogLevel | '', limit = 120): Promise<JobLogRecord[]> {
    const qs = new URLSearchParams();
    if (level) qs.set('level', level);
    qs.set('limit', String(limit));
    const res = await authFetch(`/api/history?${qs.toString()}`);
    const data = await parseJson<{ logs: JobLogRecord[] }>(res);
    return data.logs;
  },
};

export type UserRole = 'USER' | 'ADMIN';

export type JobStatus =
  | 'PENDING'
  | 'SCHEDULED'
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'RETRYING'
  | 'FAILED'
  | 'CANCELLED';

export type JobPriority = 'HIGH' | 'NORMAL' | 'LOW';

export type JobType =
  | 'REPORT_GENERATION'
  | 'TEXT_PROCESSING'
  | 'DATA_TRANSFORMATION'
  | 'NOTIFICATION_DELIVERY'
  | 'CONTROLLED_FAILURE';

export type WorkerState = 'IDLE' | 'BUSY' | 'CRASHED' | 'STOPPED';

export type AttemptStatus =
  | 'RUNNING'
  | 'SUCCEEDED'
  | 'FAILED'
  | 'LEASE_EXPIRED'
  | 'CANCELLED';

export type LogLevel = 'INFO' | 'WARN' | 'ERROR';

export const PRIORITY_RANK: Record<JobPriority, number> = {
  HIGH: 3,
  NORMAL: 2,
  LOW: 1,
};

/**
 * Valid job lifecycle transitions enforced identically on both the live engine
 * and the Java 21 Spring Boot JobStateMachine.
 */
export const ALLOWED_JOB_TRANSITIONS: Record<JobStatus, ReadonlyArray<JobStatus>> = {
  PENDING: ['RUNNING', 'CANCELLED', 'SCHEDULED'],
  SCHEDULED: ['PENDING', 'RUNNING', 'CANCELLED'],
  RUNNING: ['SUCCEEDED', 'RETRYING', 'FAILED', 'PENDING'],
  RETRYING: ['RUNNING', 'FAILED', 'CANCELLED'],
  FAILED: ['PENDING', 'CANCELLED'], // Requeue -> PENDING
  SUCCEEDED: [],
  CANCELLED: ['PENDING'], // Admin requeue -> PENDING
};

export function canTransitionJobStatus(from: JobStatus, to: JobStatus): boolean {
  return ALLOWED_JOB_TRANSITIONS[from].includes(to);
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  createdAt: string;
}

export interface JobRecord {
  id: string;
  name: string;
  description: string;
  jobType: JobType;
  priority: JobPriority;
  priorityRank: number;
  status: JobStatus;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  idempotencyKey: string | null;
  maxRetries: number;
  attemptCount: number;
  backoffBaseMs: number;
  scheduledAt: string;
  nextRetryAt: string | null;
  startedAt: string | null;
  completedAt: string | null;
  executionDurationMs: number | null;
  leaseOwner: string | null;
  leaseExpiresAt: string | null;
  lastError: string | null;
  inDeadLetterQueue: boolean;
  createdByUserId: number;
  createdByEmail?: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobAttemptRecord {
  id: string;
  jobId: string;
  attemptNumber: number;
  workerId: string;
  status: AttemptStatus;
  errorMessage: string | null;
  outputSummary: Record<string, unknown> | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
}

export interface JobLogRecord {
  id: number;
  jobId: string;
  jobName?: string;
  attemptId: string | null;
  workerId: string | null;
  level: LogLevel;
  message: string;
  createdAt: string;
}

export interface WorkerRecord {
  id: string;
  hostname: string;
  state: WorkerState;
  concurrencySlot: number;
  activeJobId: string | null;
  activeJobName?: string | null;
  jobsProcessed: number;
  jobsFailed: number;
  lastHeartbeatAt: string;
  startedAt: string;
  updatedAt: string;
}

export interface DashboardMetrics {
  totalJobs: number;
  pendingJobs: number;
  scheduledJobs: number;
  runningJobs: number;
  retryingJobs: number;
  succeededJobs: number;
  failedJobs: number;
  cancelledJobs: number;
  dlqCount: number;
  totalRetries: number;
  activeWorkers: number;
  busyWorkers: number;
  crashedWorkers: number;
  queueDepth: number;
  avgExecutionMs: number;
  successRate: number;
  leaseRecoveryCount: number;
  statusBreakdown: Array<{ status: JobStatus; count: number }>;
  typeBreakdown: Array<{ jobType: JobType; label: string; succeeded: number; failed: number; active: number }>;
  priorityQueue: Array<{ priority: JobPriority; count: number }>;
  hourlyThroughput: Array<{ bucket: string; succeeded: number; failed: number; total: number }>;
  recentJobs: JobRecord[];
  workers: WorkerRecord[];
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export const JOB_TYPE_LABELS: Record<JobType, string> = {
  REPORT_GENERATION: 'Report Generation',
  TEXT_PROCESSING: 'Text Processing',
  DATA_TRANSFORMATION: 'Data Transformation',
  NOTIFICATION_DELIVERY: 'Notification Delivery',
  CONTROLLED_FAILURE: 'Controlled Failure Demo',
};

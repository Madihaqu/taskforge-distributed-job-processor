import { and, asc, desc, eq, gte, ilike, inArray, lt, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import { jobAttempts, jobExecutionLogs, jobs, users, workers } from './schema.ts';
import {
  JOB_TYPE_LABELS,
  PRIORITY_RANK,
  canTransitionJobStatus,
  type AttemptStatus,
  type DashboardMetrics,
  type JobAttemptRecord,
  type JobLogRecord,
  type JobPriority,
  type JobRecord,
  type JobStatus,
  type JobType,
  type LogLevel,
  type PaginatedResponse,
  type UserProfile,
  type UserRole,
  type WorkerRecord,
  type WorkerState,
} from '../shared/types.ts';

function dbError(message: string, cause: unknown): Error {
  console.error(message, cause);
  return new Error('Database operation failed. Please try again shortly.', { cause });
}

function toIso(value: Date | string | null | undefined): string | null {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function mapUser(row: typeof users.$inferSelect): UserProfile {
  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    role: row.role as UserRole,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

function mapJob(row: typeof jobs.$inferSelect, createdByEmail?: string): JobRecord {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    jobType: row.jobType as JobType,
    priority: row.priority as JobPriority,
    priorityRank: row.priorityRank,
    status: row.status as JobStatus,
    payload: row.payload ?? {},
    result: row.result ?? null,
    idempotencyKey: row.idempotencyKey,
    maxRetries: row.maxRetries,
    attemptCount: row.attemptCount,
    backoffBaseMs: row.backoffBaseMs,
    scheduledAt: toIso(row.scheduledAt) ?? new Date().toISOString(),
    nextRetryAt: toIso(row.nextRetryAt),
    startedAt: toIso(row.startedAt),
    completedAt: toIso(row.completedAt),
    executionDurationMs: row.executionDurationMs,
    leaseOwner: row.leaseOwner,
    leaseExpiresAt: toIso(row.leaseExpiresAt),
    lastError: row.lastError,
    inDeadLetterQueue: row.inDeadLetterQueue,
    createdByUserId: row.createdByUserId,
    createdByEmail,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
    updatedAt: toIso(row.updatedAt) ?? new Date().toISOString(),
  };
}

function mapWorker(row: typeof workers.$inferSelect, activeJobName?: string | null): WorkerRecord {
  return {
    id: row.id,
    hostname: row.hostname,
    state: row.state as WorkerState,
    concurrencySlot: row.concurrencySlot,
    activeJobId: row.activeJobId,
    activeJobName: activeJobName ?? null,
    jobsProcessed: row.jobsProcessed,
    jobsFailed: row.jobsFailed,
    lastHeartbeatAt: toIso(row.lastHeartbeatAt) ?? new Date().toISOString(),
    startedAt: toIso(row.startedAt) ?? new Date().toISOString(),
    updatedAt: toIso(row.updatedAt) ?? new Date().toISOString(),
  };
}

function mapAttempt(row: typeof jobAttempts.$inferSelect): JobAttemptRecord {
  return {
    id: row.id,
    jobId: row.jobId,
    attemptNumber: row.attemptNumber,
    workerId: row.workerId,
    status: row.status as AttemptStatus,
    errorMessage: row.errorMessage,
    outputSummary: row.outputSummary ?? null,
    startedAt: toIso(row.startedAt) ?? new Date().toISOString(),
    completedAt: toIso(row.completedAt),
    durationMs: row.durationMs,
  };
}

function mapLog(row: typeof jobExecutionLogs.$inferSelect, jobName?: string): JobLogRecord {
  return {
    id: row.id,
    jobId: row.jobId,
    jobName,
    attemptId: row.attemptId,
    workerId: row.workerId,
    level: row.level as LogLevel,
    message: row.message,
    createdAt: toIso(row.createdAt) ?? new Date().toISOString(),
  };
}

export async function getOrCreateUser(
  uid: string,
  email: string,
  displayName: string,
): Promise<UserProfile> {
  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (existing[0]) {
      const updated = await db
        .update(users)
        .set({ email, displayName, updatedAt: new Date() })
        .where(eq(users.uid, uid))
        .returning();
      return mapUser(updated[0]);
    }

    // First user or designated reviewer email receives ADMIN role; subsequent users default to USER.
    const countResult = await db.select({ count: sql<number>`count(*)::int` }).from(users);
    const totalUsers = countResult[0]?.count ?? 0;
    const isAdminEmail = email.toLowerCase() === '18madihaqureshi@gmail.com';
    const role: UserRole = totalUsers === 0 || isAdminEmail ? 'ADMIN' : 'USER';

    const inserted = await db
      .insert(users)
      .values({ uid, email, displayName, role })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName, updatedAt: new Date() },
      })
      .returning();
    return mapUser(inserted[0]);
  } catch (error) {
    throw dbError('User upsert failed:', error);
  }
}

export interface CreateJobInput {
  name: string;
  description: string;
  jobType: JobType;
  priority: JobPriority;
  payload: Record<string, unknown>;
  idempotencyKey?: string | null;
  maxRetries: number;
  backoffBaseMs: number;
  scheduledAt?: Date | null;
  createdByUserId: number;
}

export async function createJobWithIdempotency(
  input: CreateJobInput,
): Promise<{ job: JobRecord; deduplicated: boolean }> {
  try {
    const cleanKey = input.idempotencyKey?.trim() || null;
    if (cleanKey) {
      const existing = await db
        .select()
        .from(jobs)
        .where(eq(jobs.idempotencyKey, cleanKey))
        .limit(1);
      if (existing[0]) {
        return { job: mapJob(existing[0]), deduplicated: true };
      }
    }

    const now = new Date();
    const scheduledAt = input.scheduledAt && input.scheduledAt > now ? input.scheduledAt : now;
    const initialStatus: JobStatus = scheduledAt > now ? 'SCHEDULED' : 'PENDING';
    const priorityRank = PRIORITY_RANK[input.priority];

    const result = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(jobs)
        .values({
          name: input.name,
          description: input.description,
          jobType: input.jobType,
          priority: input.priority,
          priorityRank,
          status: initialStatus,
          payload: input.payload,
          idempotencyKey: cleanKey,
          maxRetries: input.maxRetries,
          backoffBaseMs: input.backoffBaseMs,
          scheduledAt,
          createdByUserId: input.createdByUserId,
          updatedAt: now,
        })
        .onConflictDoNothing({ target: jobs.idempotencyKey })
        .returning();

      if (!inserted[0] && cleanKey) {
        // Race-safe fallback: another concurrent transaction inserted the same idempotency key.
        const existing = await tx
          .select()
          .from(jobs)
          .where(eq(jobs.idempotencyKey, cleanKey))
          .limit(1);
        if (existing[0]) {
          return { row: existing[0], deduplicated: true };
        }
      }

      const row = inserted[0];
      if (!row) {
        throw new Error('Failed to insert job record.');
      }

      await tx.insert(jobExecutionLogs).values({
        jobId: row.id,
        level: 'INFO',
        message:
          initialStatus === 'SCHEDULED'
            ? `Job enqueued as SCHEDULED (${input.priority} priority) for ${scheduledAt.toISOString()}`
            : `Job enqueued as PENDING (${input.priority} priority, maxRetries=${input.maxRetries})`,
      });

      return { row, deduplicated: false };
    });

    return { job: mapJob(result.row), deduplicated: result.deduplicated };
  } catch (error) {
    throw dbError('Job creation failed:', error);
  }
}

export interface ListJobsFilter {
  search?: string;
  status?: JobStatus;
  priority?: JobPriority;
  jobType?: JobType;
  dlqOnly?: boolean;
  page?: number;
  pageSize?: number;
  sortBy?: 'createdAt' | 'priority' | 'scheduledAt' | 'status' | 'duration';
  sortDir?: 'asc' | 'desc';
  restrictToUserId?: number;
}

export async function listJobs(filter: ListJobsFilter): Promise<PaginatedResponse<JobRecord>> {
  try {
    const page = Math.max(1, filter.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, filter.pageSize ?? 20));
    const offset = (page - 1) * pageSize;

    const conditions = [];
    if (filter.status) {
      conditions.push(eq(jobs.status, filter.status));
    }
    if (filter.priority) {
      conditions.push(eq(jobs.priority, filter.priority));
    }
    if (filter.jobType) {
      conditions.push(eq(jobs.jobType, filter.jobType));
    }
    if (filter.dlqOnly) {
      conditions.push(eq(jobs.inDeadLetterQueue, true));
    }
    if (filter.restrictToUserId !== undefined) {
      conditions.push(eq(jobs.createdByUserId, filter.restrictToUserId));
    }
    if (filter.search?.trim()) {
      const pattern = `%${filter.search.trim()}%`;
      conditions.push(
        or(
          ilike(jobs.name, pattern),
          ilike(jobs.description, pattern),
          ilike(jobs.idempotencyKey, pattern),
          ilike(jobs.leaseOwner, pattern),
        ),
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const dir = filter.sortDir === 'asc' ? asc : desc;
    let orderExpr;
    switch (filter.sortBy) {
      case 'priority':
        orderExpr = [dir(jobs.priorityRank), asc(jobs.scheduledAt), asc(jobs.createdAt)];
        break;
      case 'scheduledAt':
        orderExpr = [dir(jobs.scheduledAt)];
        break;
      case 'status':
        orderExpr = [dir(jobs.status), desc(jobs.createdAt)];
        break;
      case 'duration':
        orderExpr = [dir(jobs.executionDurationMs), desc(jobs.createdAt)];
        break;
      default:
        orderExpr = [dir(jobs.createdAt)];
    }

    const [rows, countRows] = await Promise.all([
      db
        .select({ job: jobs, email: users.email })
        .from(jobs)
        .leftJoin(users, eq(jobs.createdByUserId, users.id))
        .where(whereClause)
        .orderBy(...orderExpr)
        .limit(pageSize)
        .offset(offset),
      db
        .select({ count: sql<number>`count(*)::int` })
        .from(jobs)
        .where(whereClause),
    ]);

    const total = countRows[0]?.count ?? 0;
    return {
      items: rows.map((r) => mapJob(r.job, r.email ?? undefined)),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    };
  } catch (error) {
    throw dbError('Listing jobs failed:', error);
  }
}

export async function getJobDetails(jobId: string): Promise<{
  job: JobRecord;
  attempts: JobAttemptRecord[];
  logs: JobLogRecord[];
} | null> {
  try {
    const rows = await db
      .select({ job: jobs, email: users.email })
      .from(jobs)
      .leftJoin(users, eq(jobs.createdByUserId, users.id))
      .where(eq(jobs.id, jobId))
      .limit(1);

    if (!rows[0]) return null;

    const [attemptRows, logRows] = await Promise.all([
      db
        .select()
        .from(jobAttempts)
        .where(eq(jobAttempts.jobId, jobId))
        .orderBy(desc(jobAttempts.attemptNumber)),
      db
        .select()
        .from(jobExecutionLogs)
        .where(eq(jobExecutionLogs.jobId, jobId))
        .orderBy(asc(jobExecutionLogs.createdAt)),
    ]);

    return {
      job: mapJob(rows[0].job, rows[0].email ?? undefined),
      attempts: attemptRows.map(mapAttempt),
      logs: logRows.map((l) => mapLog(l, rows[0].job.name)),
    };
  } catch (error) {
    throw dbError('Fetching job details failed:', error);
  }
}

export async function cancelJob(jobId: string, actorEmail: string): Promise<JobRecord | { error: string; code: number }> {
  try {
    return await db.transaction(async (tx) => {
      const existing = await tx.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
      if (!existing[0]) {
        return { error: 'Job not found.', code: 404 };
      }
      const currentStatus = existing[0].status as JobStatus;
      if (!canTransitionJobStatus(currentStatus, 'CANCELLED')) {
        return {
          error: `Cannot cancel job in ${currentStatus} state. Only PENDING, SCHEDULED, RETRYING, or FAILED jobs can be cancelled.`,
          code: 409,
        };
      }

      const now = new Date();
      const updated = await tx
        .update(jobs)
        .set({
          status: 'CANCELLED',
          leaseOwner: null,
          leaseExpiresAt: null,
          nextRetryAt: null,
          completedAt: now,
          updatedAt: now,
        })
        .where(eq(jobs.id, jobId))
        .returning();

      await tx.insert(jobExecutionLogs).values({
        jobId,
        level: 'WARN',
        message: `Job cancelled manually by ${actorEmail} (previous state: ${currentStatus})`,
      });

      return mapJob(updated[0]);
    });
  } catch (error) {
    throw dbError('Job cancellation failed:', error);
  }
}

export async function requeueJob(jobId: string, actorEmail: string): Promise<JobRecord | { error: string; code: number }> {
  try {
    return await db.transaction(async (tx) => {
      const existing = await tx.select().from(jobs).where(eq(jobs.id, jobId)).limit(1);
      if (!existing[0]) {
        return { error: 'Job not found.', code: 404 };
      }
      const currentStatus = existing[0].status as JobStatus;
      if (!canTransitionJobStatus(currentStatus, 'PENDING')) {
        return {
          error: `Cannot requeue job in ${currentStatus} state.`,
          code: 409,
        };
      }

      const now = new Date();
      const updated = await tx
        .update(jobs)
        .set({
          status: 'PENDING',
          inDeadLetterQueue: false,
          scheduledAt: now,
          nextRetryAt: null,
          leaseOwner: null,
          leaseExpiresAt: null,
          completedAt: null,
          attemptCount: 0,
          lastError: null,
          updatedAt: now,
        })
        .where(eq(jobs.id, jobId))
        .returning();

      await tx.insert(jobExecutionLogs).values({
        jobId,
        level: 'INFO',
        message: `Job manually requeued from ${currentStatus} to PENDING by ${actorEmail}. Attempt counter reset.`,
      });

      return mapJob(updated[0]);
    });
  } catch (error) {
    throw dbError('Job requeue failed:', error);
  }
}

export async function upsertWorkerHeartbeat(
  workerId: string,
  hostname: string,
  concurrencySlot: number,
  state: WorkerState,
  activeJobId: string | null = null,
): Promise<void> {
  try {
    const now = new Date();
    await db
      .insert(workers)
      .values({
        id: workerId,
        hostname,
        state,
        concurrencySlot,
        activeJobId,
        lastHeartbeatAt: now,
        startedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: workers.id,
        set: {
          state,
          activeJobId,
          lastHeartbeatAt: now,
          updatedAt: now,
        },
      });
  } catch (error) {
    console.error(`Worker heartbeat update failed for ${workerId}:`, error);
  }
}

export async function incrementWorkerStats(
  workerId: string,
  succeeded: boolean,
): Promise<void> {
  try {
    const now = new Date();
    await db
      .update(workers)
      .set({
        state: 'IDLE',
        activeJobId: null,
        jobsProcessed: succeeded ? sql`${workers.jobsProcessed} + 1` : workers.jobsProcessed,
        jobsFailed: !succeeded ? sql`${workers.jobsFailed} + 1` : workers.jobsFailed,
        lastHeartbeatAt: now,
        updatedAt: now,
      })
      .where(eq(workers.id, workerId));
  } catch (error) {
    console.error(`Worker stats update failed for ${workerId}:`, error);
  }
}

/**
 * Atomic job claiming using PostgreSQL row-level locking:
 *   SELECT ... FROM jobs WHERE ... ORDER BY priority_rank DESC, scheduled_at ASC, created_at ASC
 *   FOR UPDATE SKIP LOCKED LIMIT 1
 *
 * Guarantees two concurrent worker threads or application instances can never claim the same job.
 */
export async function claimNextEligibleJob(
  workerId: string,
  leaseDurationMs: number,
): Promise<{ job: JobRecord; attemptId: string; attemptNumber: number } | null> {
  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      const leaseExpiresAt = new Date(now.getTime() + leaseDurationMs);

      const claimed = await tx.execute(sql`
        WITH next_job AS (
          SELECT id
          FROM jobs
          WHERE (
            status IN ('PENDING', 'SCHEDULED')
            AND scheduled_at <= ${now}
          ) OR (
            status = 'RETRYING'
            AND (next_retry_at IS NULL OR next_retry_at <= ${now})
          )
          ORDER BY priority_rank DESC, scheduled_at ASC, created_at ASC
          FOR UPDATE SKIP LOCKED
          LIMIT 1
        )
        UPDATE jobs j
        SET
          status = 'RUNNING',
          lease_owner = ${workerId},
          lease_expires_at = ${leaseExpiresAt},
          attempt_count = j.attempt_count + 1,
          started_at = COALESCE(j.started_at, ${now}),
          updated_at = ${now}
        FROM next_job
        WHERE j.id = next_job.id
        RETURNING j.*
      `);

      const row = claimed.rows[0] as Record<string, unknown> | undefined;
      if (!row) return null;

      const jobId = String(row.id);
      const attemptNumber = Number(row.attempt_count);

      const attemptRows = await tx
        .insert(jobAttempts)
        .values({
          jobId,
          attemptNumber,
          workerId,
          status: 'RUNNING',
          startedAt: now,
        })
        .returning();

      const attemptId = attemptRows[0].id;

      await tx.insert(jobExecutionLogs).values({
        jobId,
        attemptId,
        workerId,
        level: 'INFO',
        message: `Claimed atomically via SKIP LOCKED (attempt #${attemptNumber}, lease expires ${leaseExpiresAt.toISOString()})`,
      });

      await tx
        .update(workers)
        .set({
          state: 'BUSY',
          activeJobId: jobId,
          lastHeartbeatAt: now,
          updatedAt: now,
        })
        .where(eq(workers.id, workerId));

      return {
        job: {
          id: jobId,
          name: String(row.name),
          description: String(row.description ?? ''),
          jobType: String(row.job_type) as JobType,
          priority: String(row.priority) as JobPriority,
          priorityRank: Number(row.priority_rank),
          status: 'RUNNING',
          payload: (row.payload as Record<string, unknown>) ?? {},
          result: (row.result as Record<string, unknown> | null) ?? null,
          idempotencyKey: row.idempotency_key ? String(row.idempotency_key) : null,
          maxRetries: Number(row.max_retries),
          attemptCount: attemptNumber,
          backoffBaseMs: Number(row.backoff_base_ms),
          scheduledAt: new Date(String(row.scheduled_at)).toISOString(),
          nextRetryAt: row.next_retry_at ? new Date(String(row.next_retry_at)).toISOString() : null,
          startedAt: row.started_at ? new Date(String(row.started_at)).toISOString() : now.toISOString(),
          completedAt: null,
          executionDurationMs: null,
          leaseOwner: workerId,
          leaseExpiresAt: leaseExpiresAt.toISOString(),
          lastError: row.last_error ? String(row.last_error) : null,
          inDeadLetterQueue: Boolean(row.in_dead_letter_queue),
          createdByUserId: Number(row.created_by_user_id),
          createdAt: new Date(String(row.created_at)).toISOString(),
          updatedAt: now.toISOString(),
        },
        attemptId,
        attemptNumber,
      };
    });
  } catch (error) {
    console.error('Atomic job claim failed:', error);
    return null;
  }
}

export async function renewJobLease(
  jobId: string,
  workerId: string,
  leaseDurationMs: number,
): Promise<boolean> {
  try {
    const now = new Date();
    const newExpiry = new Date(now.getTime() + leaseDurationMs);
    const updated = await db
      .update(jobs)
      .set({ leaseExpiresAt: newExpiry, updatedAt: now })
      .where(and(eq(jobs.id, jobId), eq(jobs.status, 'RUNNING'), eq(jobs.leaseOwner, workerId)))
      .returning({ id: jobs.id });
    return updated.length > 0;
  } catch (error) {
    console.error('Lease renewal failed:', error);
    return false;
  }
}

export async function markJobSucceeded(
  jobId: string,
  attemptId: string,
  workerId: string,
  result: Record<string, unknown>,
  durationMs: number,
  logs: string[],
): Promise<boolean> {
  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      // Fencing check: only the current lease owner can finalize the job as SUCCEEDED.
      const updated = await tx
        .update(jobs)
        .set({
          status: 'SUCCEEDED',
          result,
          completedAt: now,
          executionDurationMs: durationMs,
          leaseOwner: null,
          leaseExpiresAt: null,
          nextRetryAt: null,
          lastError: null,
          inDeadLetterQueue: false,
          updatedAt: now,
        })
        .where(and(eq(jobs.id, jobId), eq(jobs.status, 'RUNNING'), eq(jobs.leaseOwner, workerId)))
        .returning({ id: jobs.id });

      if (updated.length === 0) {
        await tx.insert(jobExecutionLogs).values({
          jobId,
          attemptId,
          workerId,
          level: 'WARN',
          message: `Skipped finalization because lease ownership changed during execution (fencing guard).`,
        });
        return false;
      }

      await tx
        .update(jobAttempts)
        .set({
          status: 'SUCCEEDED',
          outputSummary: result,
          completedAt: now,
          durationMs,
        })
        .where(eq(jobAttempts.id, attemptId));

      for (const line of logs) {
        await tx.insert(jobExecutionLogs).values({
          jobId,
          attemptId,
          workerId,
          level: 'INFO',
          message: line,
        });
      }

      await tx.insert(jobExecutionLogs).values({
        jobId,
        attemptId,
        workerId,
        level: 'INFO',
        message: `Job SUCCEEDED in ${durationMs}ms.`,
      });

      return true;
    });
  } catch (error) {
    console.error('Marking job succeeded failed:', error);
    return false;
  }
}

export async function markJobFailedOrRetry(
  jobId: string,
  attemptId: string,
  workerId: string,
  errorMessage: string,
  durationMs: number,
  attemptCount: number,
  maxRetries: number,
  backoffBaseMs: number,
): Promise<{ nextStatus: 'RETRYING' | 'FAILED'; delayMs: number | null }> {
  const canRetry = attemptCount <= maxRetries;
  // Exponential backoff with bounded jitter: base * 2^(attempt-1), capped at 60s.
  const rawBackoff = Math.min(60_000, backoffBaseMs * Math.pow(2, Math.max(0, attemptCount - 1)));
  const jitter = Math.floor(Math.random() * Math.min(750, rawBackoff * 0.25));
  const delayMs = canRetry ? rawBackoff + jitter : null;
  const nextStatus: 'RETRYING' | 'FAILED' = canRetry ? 'RETRYING' : 'FAILED';

  try {
    await db.transaction(async (tx) => {
      const now = new Date();
      const nextRetryAt = delayMs !== null ? new Date(now.getTime() + delayMs) : null;

      const updated = await tx
        .update(jobs)
        .set({
          status: nextStatus,
          lastError: errorMessage,
          nextRetryAt,
          completedAt: nextStatus === 'FAILED' ? now : null,
          executionDurationMs: durationMs,
          leaseOwner: null,
          leaseExpiresAt: null,
          inDeadLetterQueue: nextStatus === 'FAILED',
          updatedAt: now,
        })
        .where(and(eq(jobs.id, jobId), eq(jobs.status, 'RUNNING'), eq(jobs.leaseOwner, workerId)))
        .returning({ id: jobs.id });

      if (updated.length === 0) return;

      await tx
        .update(jobAttempts)
        .set({
          status: 'FAILED',
          errorMessage,
          completedAt: now,
          durationMs,
        })
        .where(eq(jobAttempts.id, attemptId));

      await tx.insert(jobExecutionLogs).values({
        jobId,
        attemptId,
        workerId,
        level: 'ERROR',
        message: `Attempt #${attemptCount} failed after ${durationMs}ms: ${errorMessage}`,
      });

      await tx.insert(jobExecutionLogs).values({
        jobId,
        attemptId,
        workerId,
        level: nextStatus === 'FAILED' ? 'ERROR' : 'WARN',
        message:
          nextStatus === 'RETRYING'
            ? `Scheduled retry in ${delayMs}ms (exponential backoff; ${maxRetries - attemptCount + 1} retries remaining).`
            : `Retry budget exhausted (${attemptCount}/${maxRetries + 1} attempts). Moved to Dead Letter Queue.`,
      });
    });
  } catch (error) {
    console.error('Marking job failed/retry failed:', error);
  }

  return { nextStatus, delayMs };
}

/**
 * Lease expiration detector & safe abandoned-job recovery.
 * Finds RUNNING jobs whose lease_expires_at < NOW() and reassigns them to PENDING
 * (or moves them to FAILED/DLQ if retry budget is exhausted).
 */
export async function recoverExpiredLeases(): Promise<number> {
  try {
    return await db.transaction(async (tx) => {
      const now = new Date();
      const expired = await tx.execute(sql`
        SELECT id, attempt_count, max_retries, lease_owner
        FROM jobs
        WHERE status = 'RUNNING'
          AND lease_expires_at IS NOT NULL
          AND lease_expires_at < ${now}
        FOR UPDATE SKIP LOCKED
      `);

      let recoveredCount = 0;
      for (const row of expired.rows as Array<Record<string, unknown>>) {
        const jobId = String(row.id);
        const attemptCount = Number(row.attempt_count);
        const maxRetries = Number(row.max_retries);
        const previousOwner = row.lease_owner ? String(row.lease_owner) : 'unknown-worker';

        const exhausted = attemptCount > maxRetries;
        const nextStatus: JobStatus = exhausted ? 'FAILED' : 'PENDING';

        await tx
          .update(jobs)
          .set({
            status: nextStatus,
            leaseOwner: null,
            leaseExpiresAt: null,
            nextRetryAt: null,
            scheduledAt: now,
            completedAt: exhausted ? now : null,
            inDeadLetterQueue: exhausted,
            lastError: `Worker lease expired (${previousOwner} stopped sending heartbeats).`,
            updatedAt: now,
          })
          .where(eq(jobs.id, jobId));

        await tx
          .update(jobAttempts)
          .set({
            status: 'LEASE_EXPIRED',
            errorMessage: `Lease expired while assigned to ${previousOwner}`,
            completedAt: now,
          })
          .where(and(eq(jobAttempts.jobId, jobId), eq(jobAttempts.status, 'RUNNING')));

        await tx.insert(jobExecutionLogs).values({
          jobId,
          workerId: previousOwner,
          level: 'WARN',
          message: exhausted
            ? `Lease expired on ${previousOwner}; retry budget exhausted, moved to Dead Letter Queue.`
            : `Lease expired on ${previousOwner}; job recovered safely and returned to PENDING queue for reassignment.`,
        });

        recoveredCount += 1;
      }

      return recoveredCount;
    });
  } catch (error) {
    console.error('Expired lease recovery failed:', error);
    return 0;
  }
}

export async function listWorkers(): Promise<WorkerRecord[]> {
  try {
    const rows = await db
      .select({ worker: workers, activeJobName: jobs.name })
      .from(workers)
      .leftJoin(jobs, eq(workers.activeJobId, jobs.id))
      .orderBy(asc(workers.id));

    return rows.map((r) => mapWorker(r.worker, r.activeJobName));
  } catch (error) {
    throw dbError('Listing workers failed:', error);
  }
}

export async function listExecutionHistory(
  limit = 100,
  level?: LogLevel,
): Promise<JobLogRecord[]> {
  try {
    const rows = await db
      .select({ log: jobExecutionLogs, jobName: jobs.name })
      .from(jobExecutionLogs)
      .leftJoin(jobs, eq(jobExecutionLogs.jobId, jobs.id))
      .where(level ? eq(jobExecutionLogs.level, level) : undefined)
      .orderBy(desc(jobExecutionLogs.createdAt))
      .limit(Math.min(250, Math.max(1, limit)));

    return rows.map((r) => mapLog(r.log, r.jobName ?? undefined));
  } catch (error) {
    throw dbError('Listing execution history failed:', error);
  }
}

export async function getDashboardMetrics(): Promise<DashboardMetrics> {
  try {
    const now = new Date();
    const twelveHoursAgo = new Date(now.getTime() - 11 * 60 * 60 * 1000);

    const [
      statusRows,
      typeRows,
      priorityRows,
      aggRows,
      leaseRecoveryRows,
      workerRows,
      recentRows,
      throughputRows,
    ] = await Promise.all([
      db
        .select({
          status: jobs.status,
          count: sql<number>`count(*)::int`,
        })
        .from(jobs)
        .groupBy(jobs.status),
      db
        .select({
          jobType: jobs.jobType,
          succeeded: sql<number>`count(*) filter (where ${jobs.status} = 'SUCCEEDED')::int`,
          failed: sql<number>`count(*) filter (where ${jobs.status} = 'FAILED')::int`,
          active: sql<number>`count(*) filter (where ${jobs.status} in ('PENDING','SCHEDULED','RUNNING','RETRYING'))::int`,
        })
        .from(jobs)
        .groupBy(jobs.jobType),
      db
        .select({
          priority: jobs.priority,
          count: sql<number>`count(*)::int`,
        })
        .from(jobs)
        .where(inArray(jobs.status, ['PENDING', 'SCHEDULED', 'RETRYING']))
        .groupBy(jobs.priority),
      db
        .select({
          totalJobs: sql<number>`count(*)::int`,
          dlqCount: sql<number>`count(*) filter (where ${jobs.inDeadLetterQueue} = true)::int`,
          totalRetries: sql<number>`coalesce(sum(greatest(${jobs.attemptCount} - 1, 0)), 0)::int`,
          avgExecutionMs: sql<number>`coalesce(avg(${jobs.executionDurationMs}) filter (where ${jobs.executionDurationMs} is not null), 0)::int`,
        })
        .from(jobs),
      db
        .select({
          count: sql<number>`count(*)::int`,
        })
        .from(jobAttempts)
        .where(eq(jobAttempts.status, 'LEASE_EXPIRED')),
      listWorkers(),
      db
        .select({ job: jobs, email: users.email })
        .from(jobs)
        .leftJoin(users, eq(jobs.createdByUserId, users.id))
        .orderBy(desc(jobs.updatedAt))
        .limit(8),
      db
        .select({
          bucket: sql<string>`to_char(date_trunc('hour', ${jobs.createdAt}), 'HH24:00')`,
          succeeded: sql<number>`count(*) filter (where ${jobs.status} = 'SUCCEEDED')::int`,
          failed: sql<number>`count(*) filter (where ${jobs.status} = 'FAILED')::int`,
          total: sql<number>`count(*)::int`,
        })
        .from(jobs)
        .where(gte(jobs.createdAt, twelveHoursAgo))
        .groupBy(sql`date_trunc('hour', ${jobs.createdAt})`)
        .orderBy(asc(sql`date_trunc('hour', ${jobs.createdAt})`)),
    ]);

    const statusMap = new Map<string, number>();
    for (const r of statusRows) {
      statusMap.set(r.status, r.count);
    }

    const pendingJobs = statusMap.get('PENDING') ?? 0;
    const scheduledJobs = statusMap.get('SCHEDULED') ?? 0;
    const runningJobs = statusMap.get('RUNNING') ?? 0;
    const retryingJobs = statusMap.get('RETRYING') ?? 0;
    const succeededJobs = statusMap.get('SUCCEEDED') ?? 0;
    const failedJobs = statusMap.get('FAILED') ?? 0;
    const cancelledJobs = statusMap.get('CANCELLED') ?? 0;

    const terminalTotal = succeededJobs + failedJobs;
    const successRate = terminalTotal > 0 ? Math.round((succeededJobs / terminalTotal) * 1000) / 10 : 100;

    const activeWorkers = workerRows.filter((w) => w.state === 'IDLE' || w.state === 'BUSY').length;
    const busyWorkers = workerRows.filter((w) => w.state === 'BUSY').length;
    const crashedWorkers = workerRows.filter((w) => w.state === 'CRASHED').length;

    const orderedStatuses: JobStatus[] = [
      'PENDING',
      'SCHEDULED',
      'RUNNING',
      'RETRYING',
      'SUCCEEDED',
      'FAILED',
      'CANCELLED',
    ];

    const priorityMap = new Map<string, number>();
    for (const r of priorityRows) {
      priorityMap.set(r.priority, r.count);
    }

    return {
      totalJobs: aggRows[0]?.totalJobs ?? 0,
      pendingJobs,
      scheduledJobs,
      runningJobs,
      retryingJobs,
      succeededJobs,
      failedJobs,
      cancelledJobs,
      dlqCount: aggRows[0]?.dlqCount ?? 0,
      totalRetries: aggRows[0]?.totalRetries ?? 0,
      activeWorkers,
      busyWorkers,
      crashedWorkers,
      queueDepth: pendingJobs + scheduledJobs + retryingJobs,
      avgExecutionMs: aggRows[0]?.avgExecutionMs ?? 0,
      successRate,
      leaseRecoveryCount: leaseRecoveryRows[0]?.count ?? 0,
      statusBreakdown: orderedStatuses.map((status) => ({
        status,
        count: statusMap.get(status) ?? 0,
      })),
      typeBreakdown: typeRows.map((r) => ({
        jobType: r.jobType as JobType,
        label: JOB_TYPE_LABELS[r.jobType as JobType] ?? r.jobType,
        succeeded: r.succeeded,
        failed: r.failed,
        active: r.active,
      })),
      priorityQueue: (['HIGH', 'NORMAL', 'LOW'] as JobPriority[]).map((priority) => ({
        priority,
        count: priorityMap.get(priority) ?? 0,
      })),
      hourlyThroughput: throughputRows,
      recentJobs: recentRows.map((r) => mapJob(r.job, r.email ?? undefined)),
      workers: workerRows,
    };
  } catch (error) {
    throw dbError('Computing dashboard metrics failed:', error);
  }
}

export async function hasActiveWork(): Promise<boolean> {
  try {
    const now = new Date();
    const rows = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(
        or(
          eq(jobs.status, 'PENDING'),
          and(eq(jobs.status, 'SCHEDULED'), lt(jobs.scheduledAt, new Date(now.getTime() + 15000))),
          eq(jobs.status, 'RUNNING'),
          eq(jobs.status, 'RETRYING'),
        ),
      )
      .limit(1);
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function countTotalJobs(): Promise<number> {
  try {
    const rows = await db.select({ count: sql<number>`count(*)::int` }).from(jobs);
    return rows[0]?.count ?? 0;
  } catch (error) {
    throw dbError('Counting jobs failed:', error);
  }
}

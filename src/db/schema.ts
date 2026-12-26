import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Engineer'),
  role: text('role').notNull().default('USER'), // 'USER' | 'ADMIN'
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const workers = pgTable('workers', {
  id: text('id').primaryKey(), // e.g., 'worker-node-1'
  hostname: text('hostname').notNull(),
  state: text('state').notNull().default('IDLE'), // 'IDLE' | 'BUSY' | 'CRASHED' | 'STOPPED'
  concurrencySlot: integer('concurrency_slot').notNull().default(1),
  activeJobId: uuid('active_job_id'),
  jobsProcessed: integer('jobs_processed').notNull().default(0),
  jobsFailed: integer('jobs_failed').notNull().default(0),
  lastHeartbeatAt: timestamp('last_heartbeat_at', { withTimezone: true }).defaultNow().notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
});

export const jobs = pgTable(
  'jobs',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    jobType: text('job_type').notNull(),
    priority: text('priority').notNull().default('NORMAL'), // 'HIGH' | 'NORMAL' | 'LOW'
    priorityRank: integer('priority_rank').notNull().default(2), // 3=HIGH, 2=NORMAL, 1=LOW
    status: text('status').notNull().default('PENDING'),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    result: jsonb('result').$type<Record<string, unknown> | null>(),
    idempotencyKey: text('idempotency_key').unique(),
    maxRetries: integer('max_retries').notNull().default(3),
    attemptCount: integer('attempt_count').notNull().default(0),
    backoffBaseMs: integer('backoff_base_ms').notNull().default(2000),
    scheduledAt: timestamp('scheduled_at', { withTimezone: true }).defaultNow().notNull(),
    nextRetryAt: timestamp('next_retry_at', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    executionDurationMs: integer('execution_duration_ms'),
    leaseOwner: text('lease_owner').references(() => workers.id, { onDelete: 'set null' }),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    lastError: text('last_error'),
    inDeadLetterQueue: boolean('in_dead_letter_queue').notNull().default(false),
    createdByUserId: integer('created_by_user_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('idx_jobs_claim_queue').on(
      table.status,
      table.priorityRank,
      table.scheduledAt,
      table.createdAt,
    ),
    index('idx_jobs_lease_expiry').on(table.status, table.leaseExpiresAt),
    index('idx_jobs_created_by').on(table.createdByUserId),
    index('idx_jobs_dlq').on(table.inDeadLetterQueue, table.status),
  ],
);

export const jobAttempts = pgTable(
  'job_attempts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    attemptNumber: integer('attempt_number').notNull(),
    workerId: text('worker_id').notNull(),
    status: text('status').notNull().default('RUNNING'), // 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'LEASE_EXPIRED' | 'CANCELLED'
    errorMessage: text('error_message'),
    outputSummary: jsonb('output_summary').$type<Record<string, unknown> | null>(),
    startedAt: timestamp('started_at', { withTimezone: true }).defaultNow().notNull(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    durationMs: integer('duration_ms'),
  },
  (table) => [index('idx_job_attempts_job_id').on(table.jobId, table.attemptNumber)],
);

export const jobExecutionLogs = pgTable(
  'job_execution_logs',
  {
    id: serial('id').primaryKey(),
    jobId: uuid('job_id')
      .references(() => jobs.id, { onDelete: 'cascade' })
      .notNull(),
    attemptId: uuid('attempt_id').references(() => jobAttempts.id, { onDelete: 'set null' }),
    workerId: text('worker_id'),
    level: text('level').notNull().default('INFO'), // 'INFO' | 'WARN' | 'ERROR'
    message: text('message').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index('idx_job_logs_job_id').on(table.jobId, table.createdAt)],
);

export const usersRelations = relations(users, ({ many }) => ({
  jobs: many(jobs),
}));

export const jobsRelations = relations(jobs, ({ one, many }) => ({
  creator: one(users, {
    fields: [jobs.createdByUserId],
    references: [users.id],
  }),
  worker: one(workers, {
    fields: [jobs.leaseOwner],
    references: [workers.id],
  }),
  attempts: many(jobAttempts),
  logs: many(jobExecutionLogs),
}));

export const jobAttemptsRelations = relations(jobAttempts, ({ one, many }) => ({
  job: one(jobs, {
    fields: [jobAttempts.jobId],
    references: [jobs.id],
  }),
  logs: many(jobExecutionLogs),
}));

export const jobExecutionLogsRelations = relations(jobExecutionLogs, ({ one }) => ({
  job: one(jobs, {
    fields: [jobExecutionLogs.jobId],
    references: [jobs.id],
  }),
  attempt: one(jobAttempts, {
    fields: [jobExecutionLogs.attemptId],
    references: [jobAttempts.id],
  }),
}));

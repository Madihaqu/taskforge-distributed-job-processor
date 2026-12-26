-- TaskForge V1 Schema Migration
-- PostgreSQL 15+ (compatible with Neon PostgreSQL SSL and local Docker PostgreSQL)

CREATE TABLE IF NOT EXISTS users (
    id              BIGSERIAL PRIMARY KEY,
    email           VARCHAR(255) NOT NULL UNIQUE,
    display_name    VARCHAR(120) NOT NULL,
    password_hash   VARCHAR(255) NOT NULL,
    role            VARCHAR(16)  NOT NULL DEFAULT 'USER' CHECK (role IN ('USER', 'ADMIN')),
    created_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS workers (
    id                VARCHAR(120) PRIMARY KEY,
    hostname          VARCHAR(255) NOT NULL,
    state             VARCHAR(24)  NOT NULL DEFAULT 'IDLE' CHECK (state IN ('IDLE', 'BUSY', 'CRASHED', 'STOPPED')),
    concurrency_slot  INTEGER      NOT NULL DEFAULT 1,
    active_job_id     UUID,
    jobs_processed    INTEGER      NOT NULL DEFAULT 0,
    jobs_failed       INTEGER      NOT NULL DEFAULT 0,
    last_heartbeat_at TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    started_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at        TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS jobs (
    id                    UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    name                  VARCHAR(120) NOT NULL,
    description           TEXT         NOT NULL DEFAULT '',
    job_type              VARCHAR(48)  NOT NULL CHECK (job_type IN (
                              'REPORT_GENERATION',
                              'TEXT_PROCESSING',
                              'DATA_TRANSFORMATION',
                              'NOTIFICATION_DELIVERY',
                              'CONTROLLED_FAILURE'
                          )),
    priority              VARCHAR(16)  NOT NULL DEFAULT 'NORMAL' CHECK (priority IN ('HIGH', 'NORMAL', 'LOW')),
    priority_rank         INTEGER      NOT NULL DEFAULT 2 CHECK (priority_rank IN (1, 2, 3)),
    status                VARCHAR(24)  NOT NULL DEFAULT 'PENDING' CHECK (status IN (
                              'PENDING',
                              'SCHEDULED',
                              'RUNNING',
                              'SUCCEEDED',
                              'RETRYING',
                              'FAILED',
                              'CANCELLED'
                          )),
    payload               JSONB        NOT NULL DEFAULT '{}'::jsonb,
    result                JSONB,
    idempotency_key       VARCHAR(128) UNIQUE,
    max_retries           INTEGER      NOT NULL DEFAULT 3 CHECK (max_retries >= 0 AND max_retries <= 10),
    attempt_count         INTEGER      NOT NULL DEFAULT 0,
    backoff_base_ms       INTEGER      NOT NULL DEFAULT 2000,
    scheduled_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    next_retry_at         TIMESTAMPTZ,
    started_at            TIMESTAMPTZ,
    completed_at          TIMESTAMPTZ,
    execution_duration_ms INTEGER,
    lease_owner           VARCHAR(120) REFERENCES workers(id) ON DELETE SET NULL,
    lease_expires_at      TIMESTAMPTZ,
    last_error            TEXT,
    in_dead_letter_queue  BOOLEAN      NOT NULL DEFAULT FALSE,
    created_by_user_id    BIGINT       NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS job_attempts (
    id             UUID         PRIMARY KEY DEFAULT gen_random_uuid(),
    job_id         UUID         NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    attempt_number INTEGER      NOT NULL,
    worker_id      VARCHAR(120) NOT NULL,
    status         VARCHAR(24)  NOT NULL DEFAULT 'RUNNING' CHECK (status IN (
                       'RUNNING', 'SUCCEEDED', 'FAILED', 'LEASE_EXPIRED', 'CANCELLED'
                   )),
    error_message  TEXT,
    output_summary JSONB,
    started_at     TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    completed_at   TIMESTAMPTZ,
    duration_ms    INTEGER
);

CREATE TABLE IF NOT EXISTS job_execution_logs (
    id         BIGSERIAL    PRIMARY KEY,
    job_id     UUID         NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
    attempt_id UUID         REFERENCES job_attempts(id) ON DELETE SET NULL,
    worker_id  VARCHAR(120),
    level      VARCHAR(16)  NOT NULL DEFAULT 'INFO' CHECK (level IN ('INFO', 'WARN', 'ERROR')),
    message    TEXT         NOT NULL,
    created_at TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

-- Indexes for fast atomic SKIP LOCKED claiming, lease expiration sweeps, and filtering
CREATE INDEX IF NOT EXISTS idx_jobs_claim_queue
    ON jobs (status, priority_rank DESC, scheduled_at ASC, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_jobs_lease_expiry
    ON jobs (status, lease_expires_at)
    WHERE status = 'RUNNING';

CREATE INDEX IF NOT EXISTS idx_jobs_dlq
    ON jobs (in_dead_letter_queue, status)
    WHERE in_dead_letter_queue = TRUE;

CREATE INDEX IF NOT EXISTS idx_jobs_created_by
    ON jobs (created_by_user_id);

CREATE INDEX IF NOT EXISTS idx_job_attempts_job_id
    ON job_attempts (job_id, attempt_number DESC);

CREATE INDEX IF NOT EXISTS idx_job_logs_job_id
    ON job_execution_logs (job_id, created_at ASC);

# TaskForge Database Design

TaskForge uses a normalized PostgreSQL schema managed via Flyway (`backend/src/main/resources/db/migration/V1__init_taskforge_schema.sql`) and mirrored in the live preview via Drizzle ORM (`src/db/schema.ts`).

## Entity Relationship Diagram

```mermaid
erDiagram
    users ||--o{ jobs : creates
    workers ||--o{ jobs : leases
    jobs ||--o{ job_attempts : records
    jobs ||--o{ job_execution_logs : logs
    job_attempts ||--o{ job_execution_logs : emits

    users {
        bigint id PK
        text email UK
        text display_name
        text password_hash
        text role "USER | ADMIN"
        timestamptz created_at
        timestamptz updated_at
    }

    workers {
        text id PK
        text hostname
        text state "IDLE | BUSY | CRASHED | STOPPED"
        int concurrency_slot
        uuid active_job_id
        int jobs_processed
        int jobs_failed
        timestamptz last_heartbeat_at
        timestamptz started_at
        timestamptz updated_at
    }

    jobs {
        uuid id PK
        text name
        text description
        text job_type
        text priority "HIGH | NORMAL | LOW"
        int priority_rank "3 | 2 | 1"
        text status "PENDING | SCHEDULED | RUNNING | SUCCEEDED | RETRYING | FAILED | CANCELLED"
        jsonb payload
        jsonb result
        text idempotency_key UK
        int max_retries
        int attempt_count
        int backoff_base_ms
        timestamptz scheduled_at
        timestamptz next_retry_at
        timestamptz started_at
        timestamptz completed_at
        int execution_duration_ms
        text lease_owner FK
        timestamptz lease_expires_at
        text last_error
        boolean in_dead_letter_queue
        bigint created_by_user_id FK
        timestamptz created_at
        timestamptz updated_at
    }

    job_attempts {
        uuid id PK
        uuid job_id FK
        int attempt_number
        text worker_id
        text status "RUNNING | SUCCEEDED | FAILED | LEASE_EXPIRED | CANCELLED"
        text error_message
        jsonb output_summary
        timestamptz started_at
        timestamptz completed_at
        int duration_ms
    }

    job_execution_logs {
        bigint id PK
        uuid job_id FK
        uuid attempt_id FK
        text worker_id
        text level "INFO | WARN | ERROR"
        text message
        timestamptz created_at
    }
```

## Key Indexing Strategy

1. **`idx_jobs_claim_queue (status, priority_rank DESC, scheduled_at ASC, created_at ASC)`**: Serves the `SELECT ... FOR UPDATE SKIP LOCKED` claim query without sequential scans.
2. **`idx_jobs_lease_expiry (status, lease_expires_at) WHERE status = 'RUNNING'`**: Partial index keeping lease recovery sweeps fast regardless of historical job volume.
3. **`idx_jobs_dlq (in_dead_letter_queue, status) WHERE in_dead_letter_queue = TRUE`**: Partial index powering Dead Letter Queue monitoring.
4. **Unique constraint on `jobs.idempotency_key`**: Guarantees duplicate submissions cannot race into creating two rows even under simultaneous requests.

# TaskForge — Fault-Tolerant Job Processing and Scheduling Platform

TaskForge is a background job processing and scheduling platform built to demonstrate practical systems engineering principles: atomic PostgreSQL job claiming, priority scheduling, concurrent worker execution, automatic retries with exponential backoff, Dead Letter Queue handling, idempotency keys, and heartbeat lease recovery.

## Problem Statement

Modern web applications need to offload slow or unreliable work (report exports, text processing, data transformations, notification delivery) from synchronous HTTP requests. A naive in-memory queue loses jobs on restarts and breaks when multiple worker instances run concurrently. TaskForge solves this using PostgreSQL as a durable, lock-safe coordination layer.

## Core Architecture

```mermaid
flowchart LR
    Client["React + TypeScript Dashboard"] -->|REST + Bearer Auth| API["TaskForge API"]
    API -->|Idempotent Insert / Cancel / Requeue| DB[("PostgreSQL")]
    subgraph Workers["Concurrent Worker Pool"]
        W1["worker-node-1"]
        W2["worker-node-2"]
        W3["worker-node-3"]
    end
    Workers -->|SELECT FOR UPDATE SKIP LOCKED| DB
    Recovery["Lease Recovery Sweep"] -->|Reclaim expired RUNNING leases| DB
    Workers -->|Attempt history & logs| DB
```

## Reliability Mechanisms Explained

### 1. Atomic Job Claiming (`SELECT ... FOR UPDATE SKIP LOCKED`)
Every worker claims its next eligible task inside a PostgreSQL transaction using row-level locking with `SKIP LOCKED`. If `worker-node-1` locks the highest-priority row, `worker-node-2` immediately skips it and locks the next row instead of blocking or duplicating execution. This remains safe across multiple application instances sharing the same database.

### 2. Priority & Scheduled Ordering
Jobs carry a `priority_rank` (`HIGH=3`, `NORMAL=2`, `LOW=1`) plus `scheduled_at` and `created_at`. The composite index `(status, priority_rank DESC, scheduled_at ASC, created_at ASC)` guarantees high-priority jobs preempt lower ones, future-scheduled jobs wait until their due timestamp, and ties resolve FIFO. In Java, `PriorityJobComparator` documents the same ordering over `PriorityQueue` / `PriorityBlockingQueue`.

### 3. Automatic Retries & Exponential Backoff
When a handler throws an exception and `attempt_count <= max_retries`, TaskForge moves the job to `RETRYING` and schedules `next_retry_at` using capped exponential backoff plus bounded jitter (`min(60s, baseMs * 2^(attempt-1)) + jitter`). Once retries are exhausted, the job transitions to `FAILED` with `in_dead_letter_queue = true` for manual inspection and requeue.

### 4. Idempotency & Duplicate Prevention
Job submissions accept an `idempotencyKey` (or `Idempotency-Key` header) enforced by a PostgreSQL `UNIQUE` constraint and conflict-safe transaction handling. Resubmitting the same key returns the existing job (`deduplicated: true`) instead of creating a duplicate task.

### 5. Worker Failure Recovery & Fencing Guards
Active workers renew a 10-second database lease (`lease_owner`, `lease_expires_at`) via heartbeats every 3.5 seconds. If a worker crashes mid-execution, its lease expires and the recovery sweep transitions the abandoned job back to `PENDING` (or DLQ if exhausted). Completion updates check `WHERE status = 'RUNNING' AND lease_owner = workerId` so a stalled worker cannot overwrite a newer attempt.

### 6. At-Least-Once vs. Exactly-Once Execution
TaskForge provides **at-least-once delivery** with lease fencing and submission idempotency. True end-to-end exactly-once execution over external side effects cannot be guaranteed without distributed two-phase commit; therefore built-in handlers are designed to be idempotent.

## Repository Structure

```text
TaskForge/
├── backend/                  # Java 21 + Spring Boot 3.4 + Flyway + JUnit 5
├── src/                      # React + TypeScript + Tailwind live frontend & Node/Postgres preview engine
├── docs/database-design.md   # Mermaid ER diagram & indexing strategy
├── .github/workflows/ci.yml  # Automated frontend build + Maven JUnit CI
├── Dockerfile                # Multi-stage React + Spring Boot production image
├── docker-compose.yml        # Local PostgreSQL 16 + TaskForge stack
├── render.yaml               # Render Docker web service blueprint
└── .env.example              # Required environment variables (no secrets)
```

## Running Locally

### Option A: Docker Compose (Full Java 21 + PostgreSQL 16)
```bash
docker compose up --build
```
Open `http://localhost:8080`. Health check: `GET /api/health`.

### Option B: Run Automated Java Tests
```bash
cd backend && mvn test
```

### Option C: Live Preview Engine (Node.js + Express + PostgreSQL)
```bash
npm install
npm run dev
```

## Deploying to Render + Neon PostgreSQL

1. Create a PostgreSQL database on **Neon** and copy the host, database name, username, and password.
2. Push this repository to **GitHub**.
3. On **Render**, choose **New → Blueprint** (or Docker Web Service) pointing to your repo (`render.yaml` is included).
4. Configure these environment variables in Render (never commit credentials):
   - `JDBC_DATABASE_URL`: `jdbc:postgresql://<neon-host>/<db>?sslmode=require`
   - `DB_USERNAME`: your Neon role name
   - `DB_PASSWORD`: your Neon password
   - `JWT_SECRET`: auto-generated or 32+ char secret
   - `DEMO_ADMIN_EMAIL` / `DEMO_ADMIN_PASSWORD`: optional initial admin seed
5. Deploy. Render builds the multi-stage `Dockerfile`, runs Flyway migrations automatically on startup, and checks `/api/health`.

### Free-Tier Notes & Limitations
- Render free web services spin down after inactivity and have limited CPU/RAM; background workers pause while the service is asleep.
- Neon free tier computes scale to zero after idle periods and enforce monthly compute/storage quotas.
- For uninterrupted 24/7 job processing, use an always-on instance tier on Render and Neon.

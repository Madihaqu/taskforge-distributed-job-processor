const ENDPOINTS = [
  { method: 'GET', path: '/api/health', auth: 'Public', desc: 'Service liveness check without probing the database pool.' },
  { method: 'GET', path: '/api/auth/me', auth: 'Bearer JWT', desc: 'Return authenticated user profile and assigned RBAC role.' },
  { method: 'GET', path: '/api/metrics', auth: 'Bearer JWT', desc: 'Aggregate queue depth, job status counts, retries, and active workers.' },
  { method: 'GET', path: '/api/jobs', auth: 'Bearer JWT', desc: 'Paginated job listing with search, status, priority, handler, DLQ, and sort params.' },
  { method: 'POST', path: '/api/jobs', auth: 'Bearer JWT', desc: 'Enqueue a job with optional Idempotency-Key header or body field.' },
  { method: 'GET', path: '/api/jobs/:id', auth: 'Owner / Admin', desc: 'Fetch job metadata, all execution attempts, and log timeline.' },
  { method: 'POST', path: '/api/jobs/:id/cancel', auth: 'Owner / Admin', desc: 'Transition an eligible PENDING, SCHEDULED, or RETRYING job to CANCELLED.' },
  { method: 'POST', path: '/api/jobs/:id/requeue', auth: 'Admin', desc: 'Reset a FAILED (DLQ) or CANCELLED job back to PENDING with attemptCount=0.' },
  { method: 'POST', path: '/api/jobs/batch-demo', auth: 'Admin', desc: 'Enqueue a real mixed-priority or concurrency batch for live worker execution.' },
  { method: 'GET', path: '/api/workers', auth: 'Bearer JWT', desc: 'Inspect worker heartbeats, processed counts, and active lease assignments.' },
  { method: 'POST', path: '/api/workers/:id/crash', auth: 'Admin', desc: 'Simulate sudden worker death to demonstrate lease expiration and recovery.' },
  { method: 'POST', path: '/api/workers/:id/restart', auth: 'Admin', desc: 'Bring a crashed or stopped worker back into the IDLE execution pool.' },
  { method: 'POST', path: '/api/workers/:id/pause', auth: 'Admin', desc: 'Pause a worker from claiming new jobs.' },
  { method: 'POST', path: '/api/workers/recover-leases', auth: 'Admin', desc: 'Trigger an immediate sweep for RUNNING jobs with expired leases.' },
  { method: 'GET', path: '/api/history', auth: 'Bearer JWT', desc: 'Retrieve recent execution log entries with optional INFO/WARN/ERROR filter.' },
];

const TRANSITIONS = [
  { from: 'PENDING', to: 'RUNNING, SCHEDULED, CANCELLED' },
  { from: 'SCHEDULED', to: 'PENDING, RUNNING, CANCELLED' },
  { from: 'RUNNING', to: 'SUCCEEDED, RETRYING, FAILED, PENDING (lease recovery)' },
  { from: 'RETRYING', to: 'RUNNING, FAILED, CANCELLED' },
  { from: 'FAILED', to: 'PENDING (manual requeue), CANCELLED' },
  { from: 'CANCELLED', to: 'PENDING (admin requeue)' },
  { from: 'SUCCEEDED', to: 'Terminal state (no outgoing transitions)' },
];

export function ApiDocsPage() {
  return (
    <div className="space-y-6 max-w-5xl">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          API &amp; Architecture Documentation
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          REST contract, state machine invariants, concurrency SQL, and Java 21 Spring Boot repository blueprint.
        </p>
      </div>

      {/* REST Endpoints Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            REST Endpoints
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 font-medium">
                <th className="py-2.5 px-5 w-20">Method</th>
                <th className="py-2.5 px-3">Path</th>
                <th className="py-2.5 px-3 w-32">Access</th>
                <th className="py-2.5 px-5">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
              {ENDPOINTS.map((ep) => (
                <tr key={`${ep.method}-${ep.path}`}>
                  <td className="py-2.5 px-5 font-mono font-semibold text-slate-900 dark:text-white">
                    {ep.method}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-blue-700 dark:text-blue-400 whitespace-nowrap">
                    {ep.path}
                  </td>
                  <td className="py-2.5 px-3 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {ep.auth}
                  </td>
                  <td className="py-2.5 px-5 text-slate-600 dark:text-slate-300">{ep.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* State Transitions */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
            Valid Job State Transitions
          </h2>
        </div>
        <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
          {TRANSITIONS.map((t) => (
            <div key={t.from} className="px-5 py-3 flex flex-wrap items-center gap-3">
              <span className="font-mono font-semibold text-slate-900 dark:text-white w-28 shrink-0">
                {t.from}
              </span>
              <span className="text-slate-400">→</span>
              <span className="font-mono text-slate-600 dark:text-slate-300">{t.to}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Example curl + Repository Structure */}
      <div className="grid md:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Idempotent Submission Example
          </h2>
          <pre className="font-mono text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto">
{`curl -X POST https://your-host/api/jobs \\
  -H "Authorization: Bearer <TOKEN>" \\
  -H "Content-Type: application/json" \\
  -H "Idempotency-Key: ledger-2026-q4" \\
  -d '{
    "name": "Q4 Ledger Export",
    "jobType": "REPORT_GENERATION",
    "priority": "HIGH",
    "maxRetries": 3,
    "backoffBaseMs": 2000,
    "payload": { "format": "CSV", "rowCount": 5000 }
  }'`}
          </pre>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-3">
            Java 21 Spring Boot Repository Layout
          </h2>
          <pre className="font-mono text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto">
{`TaskForge/
├── backend/                # Java 21 + Spring Boot 3.4 + Maven
│   ├── pom.xml
│   └── src/
│       ├── main/java/com/taskforge/
│       │   ├── controller/ # REST + Health + SPA fallback
│       │   ├── service/    # State machine, claims, recovery
│       │   ├── worker/     # Thread pool & safe task handlers
│       │   ├── repository/ # JPA + SKIP LOCKED native SQL
│       │   ├── entity/     # Relational JPA entities
│       │   ├── security/   # BCrypt + JWT + RBAC config
│       │   ├── dto/        # Validated Java 21 records
│       │   └── exception/  # Centralized error handler
│       ├── main/resources/db/migration/V1__*.sql
│       └── test/java/com/taskforge/ # Unit + Concurrency
├── docs/                   # Architecture, ERD, API, Testing
├── .github/workflows/ci.yml
├── Dockerfile              # Multi-stage React + Spring JAR
├── docker-compose.yml      # Local Postgres 16 + TaskForge
└── render.yaml             # Render Docker + Neon config`}
          </pre>
        </div>
      </div>

      {/* Live Preview vs Java Deployment Note */}
      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs text-slate-600 dark:text-slate-400 leading-relaxed space-y-2">
        <p className="font-display text-sm font-semibold text-slate-900 dark:text-white">
          Engineering Notes
        </p>
        <p>
          <strong>Live Preview Runtime:</strong> This interactive console runs against a real Cloud SQL PostgreSQL database with Drizzle ORM, Firebase Authentication, and a multi-worker Node.js execution engine implementing the exact same <code className="font-mono">SELECT FOR UPDATE SKIP LOCKED</code> SQL, unique idempotency constraint, exponential backoff with jitter, and lease-expiration fencing guards as the Java 21 backend.
        </p>
        <p>
          <strong>Production Repository:</strong> The <code className="font-mono">backend/</code> directory contains the complete Java 21, Spring Boot, Spring Security (BCrypt + JWT), Flyway, and JUnit 5/Mockito implementation packaged via the root multi-stage <code className="font-mono">Dockerfile</code> for GitHub Actions CI, Render deployment, and Neon PostgreSQL.
        </p>
      </div>
    </div>
  );
}

import { ArrowRight, Layers, Moon, RefreshCw, ShieldCheck, Sun } from 'lucide-react';

interface AuthGateProps {
  onSignIn: () => void;
  signingIn: boolean;
  error: string | null;
  darkMode: boolean;
  onToggleDark: () => void;
}

export function AuthGate({ onSignIn, signingIn, error, darkMode, onToggleDark }: AuthGateProps) {
  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      <header className="flex items-center justify-between gap-8 px-6 md:px-10 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap shrink-0">
          TaskForge
        </span>
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400">
          <a href="#capabilities" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
            Capabilities
          </a>
          <a href="#guarantees" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
            Guarantees
          </a>
          <a href="#stack" className="hover:text-slate-900 dark:hover:text-slate-100 transition-colors whitespace-nowrap shrink-0">
            Architecture
          </a>
        </nav>
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onToggleDark}
            aria-label="Toggle color theme"
            className="p-2 rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onSignIn}
            disabled={signingIn}
            className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {signingIn ? 'Signing in...' : 'Sign in'}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 md:px-10 py-14 md:py-20">
        <div className="grid lg:grid-cols-12 gap-12 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center">
            <p className="text-xs font-medium text-blue-700 dark:text-blue-400 mb-3">
              Distributed Background Processing · PostgreSQL &amp; Java 21 Spring Boot
            </p>
            <h1 className="font-display text-4xl md:text-5xl font-bold tracking-tight leading-[1.08] text-slate-900 dark:text-white mb-5">
              Fault-tolerant job scheduling built for reliable execution.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl mb-8">
              Submit prioritized background jobs, claim work atomically across concurrent threads with{' '}
              <code className="font-mono text-sm text-slate-800 dark:text-slate-200">
                SELECT FOR UPDATE SKIP LOCKED
              </code>
              , retry transient failures with exponential backoff, and recover abandoned leases when workers fail.
            </p>

            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={onSignIn}
                disabled={signingIn}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {signingIn ? 'Opening Google Sign-In...' : 'Sign in with Google'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Protected by authenticated PostgreSQL API routes
              </span>
            </div>

            {error && (
              <p className="mt-4 text-sm text-rose-700 dark:text-rose-400" role="alert">
                {error}
              </p>
            )}
          </div>

          <div className="lg:col-span-5 flex flex-col justify-between bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-white mb-4">
                Atomic Claim Transaction
              </h2>
              <pre className="font-mono text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg p-4 overflow-x-auto">
{`WITH next_job AS (
  SELECT id FROM jobs
  WHERE status IN ('PENDING','SCHEDULED')
    AND scheduled_at <= NOW()
  ORDER BY
    priority_rank DESC,
    scheduled_at ASC,
    created_at ASC
  FOR UPDATE SKIP LOCKED
  LIMIT 1
)
UPDATE jobs j
SET status = 'RUNNING',
    lease_owner = $1,
    lease_expires_at = $2,
    attempt_count = j.attempt_count + 1
FROM next_job WHERE j.id = next_job.id
RETURNING j.*;`}
              </pre>
            </div>
            <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Zero double-claims across instances</span>
              <span className="font-mono tabular-nums">B-Tree Indexed</span>
            </div>
          </div>
        </div>

        <section
          id="capabilities"
          className="mt-16 pt-12 border-t border-slate-200 dark:border-slate-800 grid md:grid-cols-3 gap-8"
        >
          <div>
            <Layers className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-3" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1.5">
              Priority &amp; Scheduled Queue
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              High, Normal, and Low priority ranks preempt lower-urgency work while respecting scheduled execution timestamps and FIFO tie-breaking.
            </p>
          </div>
          <div id="guarantees">
            <RefreshCw className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-3" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1.5">
              Retries, Backoff &amp; DLQ
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Failed jobs record full error context and attempt history, reschedule with capped exponential backoff plus jitter, and route exhausted tasks to the Dead Letter Queue.
            </p>
          </div>
          <div id="stack">
            <ShieldCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 mb-3" />
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white mb-1.5">
              Idempotency &amp; Lease Recovery
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Unique database constraints prevent duplicate submissions under concurrent requests, while heartbeat leases let healthy workers recover abandoned jobs safely.
            </p>
          </div>
        </section>
      </main>

      <footer className="px-6 md:px-10 py-5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <span>TaskForge · Fault-Tolerant Job Processing Platform</span>
        <span>At-least-once delivery with idempotency keys and fencing guards</span>
      </footer>
    </div>
  );
}

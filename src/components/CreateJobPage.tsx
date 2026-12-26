import { useState } from 'react';
import { CheckCircle2, KeyRound, Send } from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  JOB_TYPE_LABELS,
  type JobPriority,
  type JobRecord,
  type JobType,
} from '../shared/types.ts';

interface CreateJobPageProps {
  onJobCreated: (job: JobRecord, deduplicated: boolean) => void;
  onCancel: () => void;
}

const DEFAULT_PAYLOADS: Record<JobType, string> = {
  REPORT_GENERATION: JSON.stringify(
    { department: 'Platform Engineering', format: 'CSV', rowCount: 3500 },
    null,
    2,
  ),
  TEXT_PROCESSING: JSON.stringify(
    {
      text: 'TaskForge processes background workloads with atomic PostgreSQL locking, exponential backoff retries, idempotent keys, and worker lease recovery.',
    },
    null,
    2,
  ),
  DATA_TRANSFORMATION: JSON.stringify(
    { values: [12, 24, 39, 51, 68, 84, 92], multiplier: 1.2 },
    null,
    2,
  ),
  NOTIFICATION_DELIVERY: JSON.stringify(
    {
      channel: 'EMAIL',
      recipient: 'ops-alerts@taskforge.internal',
      subject: 'Daily TaskForge Digest',
    },
    null,
    2,
  ),
  CONTROLLED_FAILURE: JSON.stringify(
    {
      failUntilAttempt: 2,
      failureReason: 'Simulated downstream timeout (503) to test exponential backoff',
    },
    null,
    2,
  ),
};

export function CreateJobPage({ onJobCreated, onCancel }: CreateJobPageProps) {
  const [name, setName] = useState('Quarterly Revenue Export');
  const [description, setDescription] = useState(
    'Generates an aggregated CSV summary using safe built-in report handler.',
  );
  const [jobType, setJobType] = useState<JobType>('REPORT_GENERATION');
  const [priority, setPriority] = useState<JobPriority>('HIGH');
  const [maxRetries, setMaxRetries] = useState(3);
  const [backoffBaseMs, setBackoffBaseMs] = useState(2000);
  const [scheduledDelaySec, setScheduledDelaySec] = useState(0);
  const [idempotencyKey, setIdempotencyKey] = useState('');
  const [payloadText, setPayloadText] = useState(DEFAULT_PAYLOADS.REPORT_GENERATION);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; jobId: string; dedup: boolean } | null>(null);

  const handleTypeChange = (nextType: JobType) => {
    setJobType(nextType);
    setPayloadText(DEFAULT_PAYLOADS[nextType]);
    if (nextType === 'CONTROLLED_FAILURE') {
      setName('Controlled Retry Verification Job');
      setDescription('Intentionally fails twice, then recovers on attempt #3 (or change failUntilAttempt to 99 to test DLQ).');
    }
  };

  const generateIdempotencyKey = () => {
    const token = `tf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    setIdempotencyKey(token);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setFeedback(null);

    let parsedPayload: Record<string, unknown> = {};
    try {
      const val = JSON.parse(payloadText || '{}');
      if (!val || typeof val !== 'object' || Array.isArray(val)) {
        throw new Error('Payload must be a JSON object.');
      }
      parsedPayload = val as Record<string, unknown>;
    } catch (err: unknown) {
      setError(err instanceof Error ? `Invalid payload JSON: ${err.message}` : 'Invalid JSON payload.');
      return;
    }

    setSubmitting(true);
    try {
      const scheduledAt =
        scheduledDelaySec > 0
          ? new Date(Date.now() + scheduledDelaySec * 1000).toISOString()
          : null;

      const { job, deduplicated } = await api.createJob({
        name: name.trim(),
        description: description.trim(),
        jobType,
        priority,
        maxRetries,
        backoffBaseMs,
        scheduledAt,
        idempotencyKey: idempotencyKey.trim() || null,
        payload: parsedPayload,
      });

      setFeedback({
        text: deduplicated
          ? `Idempotency key matched an existing job (${job.id.slice(0, 8)}). No duplicate job was created.`
          : `Job submitted as ${job.status} (${job.id.slice(0, 8)}).`,
        jobId: job.id,
        dedup: deduplicated,
      });
      onJobCreated(job, deduplicated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to submit job.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
          Submit Background Job
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Configure priority, scheduling delay, retry backoff, and optional idempotency key.
        </p>
      </div>

      {feedback && (
        <div
          className={`p-4 rounded-xl border text-sm flex items-start gap-2.5 ${
            feedback.dedup
              ? 'border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200'
              : 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {error && (
        <div className="p-4 rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 text-sm text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
      >
        <div className="grid md:grid-cols-2 gap-4">
          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Job Name
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={120}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description
            </label>
            <input
              type="text"
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Job Handler
            </label>
            <select
              value={jobType}
              onChange={(e) => handleTypeChange(e.target.value as JobType)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              {(Object.keys(JOB_TYPE_LABELS) as JobType[]).map((t) => (
                <option key={t} value={t}>
                  {JOB_TYPE_LABELS[t]}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Priority
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-lg">
              {(['HIGH', 'NORMAL', 'LOW'] as JobPriority[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPriority(p)}
                  className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                    priority === p
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {p === 'HIGH' ? 'High' : p === 'NORMAL' ? 'Normal' : 'Low'}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Max Retry Attempts
            </label>
            <input
              type="number"
              min={0}
              max={10}
              value={maxRetries}
              onChange={(e) => setMaxRetries(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Backoff Base (ms)
            </label>
            <input
              type="number"
              min={500}
              max={30000}
              step={250}
              value={backoffBaseMs}
              onChange={(e) => setBackoffBaseMs(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Schedule Delay (seconds)
            </label>
            <input
              type="number"
              min={0}
              max={86400}
              value={scheduledDelaySec}
              onChange={(e) => setScheduledDelaySec(Number(e.target.value))}
              className="w-full px-3 py-2 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              0 = enqueue immediately as PENDING; &gt;0 = defer as SCHEDULED.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Idempotency Key (optional)
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={128}
                value={idempotencyKey}
                onChange={(e) => setIdempotencyKey(e.target.value)}
                placeholder="e.g. report-2026-q4"
                className="flex-1 px-3 py-2 text-sm font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <button
                type="button"
                onClick={generateIdempotencyKey}
                title="Generate unique idempotency key"
                className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer shrink-0"
              >
                <KeyRound className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              Submitting the same key twice returns the original job without duplication.
            </p>
          </div>

          <div className="md:col-span-2">
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Job Payload (JSON)
            </label>
            <textarea
              rows={5}
              value={payloadText}
              onChange={(e) => setPayloadText(e.target.value)}
              className="w-full px-3 py-2.5 text-xs font-mono rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>
        </div>

        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex items-center gap-1.5 px-5 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            {submitting ? 'Submitting...' : 'Submit Job'}
          </button>
        </div>
      </form>
    </div>
  );
}

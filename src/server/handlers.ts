import crypto from 'crypto';
import type { JobRecord, JobType } from '../shared/types.ts';

export interface TaskExecutionOutput {
  result: Record<string, unknown>;
  logs: string[];
}

export interface TaskHandlerContext {
  signal: AbortSignal;
  workerId: string;
  attemptNumber: number;
}

function sleepWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Worker interrupted before task completed.'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Worker interrupted (lease crash simulation or shutdown).'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

async function handleReportGeneration(
  job: JobRecord,
  ctx: TaskHandlerContext,
): Promise<TaskExecutionOutput> {
  const rows = Math.min(50_000, Math.max(100, Number(job.payload.rowCount ?? 1250)));
  const format = String(job.payload.format ?? 'CSV').toUpperCase();
  const section = String(job.payload.department ?? 'Platform Engineering');

  const logs = [`Initializing ${format} report builder for ${section} (${rows} rows).`];
  await sleepWithAbort(900 + Math.floor(Math.random() * 600), ctx.signal);

  const syntheticTotal = Math.round(rows * 18.42 * 100) / 100;
  const checksum = crypto
    .createHash('sha256')
    .update(`${job.id}:${rows}:${format}:${ctx.attemptNumber}`)
    .digest('hex')
    .slice(0, 16);

  logs.push(`Aggregated ${rows} records into ${format} summary (checksum=${checksum}).`);

  return {
    result: {
      reportFormat: format,
      department: section,
      rowsProcessed: rows,
      computedVolume: syntheticTotal,
      sha256Prefix: checksum,
      generatedAt: new Date().toISOString(),
    },
    logs,
  };
}

async function handleTextProcessing(
  job: JobRecord,
  ctx: TaskHandlerContext,
): Promise<TaskExecutionOutput> {
  const input = String(
    job.payload.text ??
      'TaskForge executes distributed background jobs with PostgreSQL row-level locking, exponential backoff retries, and lease-based failure recovery.',
  );
  const logs = [`Analyzing input text (${input.length} characters).`];
  await sleepWithAbort(500 + Math.floor(Math.random() * 450), ctx.signal);

  const words = input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const frequency = new Map<string, number>();
  for (const w of words) {
    if (w.length >= 4) {
      frequency.set(w, (frequency.get(w) ?? 0) + 1);
    }
  }
  const topTerms = [...frequency.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([term, count]) => ({ term, count }));

  logs.push(`Tokenized ${words.length} words (${frequency.size} unique terms >= 4 chars).`);

  return {
    result: {
      characterCount: input.length,
      wordCount: words.length,
      uniqueSignificantTerms: frequency.size,
      topTerms,
      normalizedPreview: words.slice(0, 12).join(' '),
    },
    logs,
  };
}

async function handleDataTransformation(
  job: JobRecord,
  ctx: TaskHandlerContext,
): Promise<TaskExecutionOutput> {
  const rawValues = Array.isArray(job.payload.values)
    ? job.payload.values.map(Number).filter((n) => Number.isFinite(n))
    : [14, 28, 42, 35, 19, 64, 51, 23];

  const multiplier = Number.isFinite(Number(job.payload.multiplier))
    ? Number(job.payload.multiplier)
    : 1.15;

  const logs = [`Running deterministic normalization pipeline on ${rawValues.length} numeric values.`];
  await sleepWithAbort(700 + Math.floor(Math.random() * 500), ctx.signal);

  const transformed = rawValues.map((v) => Math.round(v * multiplier * 100) / 100);
  const sum = Math.round(transformed.reduce((acc, v) => acc + v, 0) * 100) / 100;
  const mean = transformed.length ? Math.round((sum / transformed.length) * 100) / 100 : 0;
  const sorted = [...transformed].sort((a, b) => a - b);
  const median =
    sorted.length === 0
      ? 0
      : sorted.length % 2 === 1
        ? sorted[Math.floor(sorted.length / 2)]
        : Math.round(((sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) * 100) / 100;

  logs.push(`Transformation complete: sum=${sum}, mean=${mean}, median=${median}.`);

  return {
    result: {
      inputCount: rawValues.length,
      multiplier,
      transformedSample: transformed.slice(0, 12),
      sum,
      mean,
      median,
      min: sorted[0] ?? 0,
      max: sorted[sorted.length - 1] ?? 0,
    },
    logs,
  };
}

async function handleNotificationDelivery(
  job: JobRecord,
  ctx: TaskHandlerContext,
): Promise<TaskExecutionOutput> {
  const channel = String(job.payload.channel ?? 'EMAIL').toUpperCase();
  const recipient = String(job.payload.recipient ?? 'ops-alerts@taskforge.internal');
  const subject = String(job.payload.subject ?? job.name);

  const logs = [`Preparing simulated ${channel} notification for ${recipient}.`];
  await sleepWithAbort(600 + Math.floor(Math.random() * 450), ctx.signal);

  const messageId = `msg_${crypto.randomBytes(6).toString('hex')}`;
  logs.push(`Notification simulated and recorded (no external message sent; id=${messageId}).`);

  return {
    result: {
      simulated: true,
      channel,
      recipient,
      subject,
      messageId,
      deliveredAt: new Date().toISOString(),
    },
    logs,
  };
}

async function handleControlledFailure(
  job: JobRecord,
  ctx: TaskHandlerContext,
): Promise<TaskExecutionOutput> {
  const failUntilAttempt =
    job.payload.failUntilAttempt !== undefined ? Number(job.payload.failUntilAttempt) : 99;
  const reason = String(
    job.payload.failureReason ?? 'Simulated downstream HTTP 503 timeout for retry verification',
  );

  await sleepWithAbort(650 + Math.floor(Math.random() * 350), ctx.signal);

  if (ctx.attemptNumber <= failUntilAttempt) {
    throw new Error(`${reason} (attempt #${ctx.attemptNumber}, threshold=${failUntilAttempt})`);
  }

  return {
    result: {
      recoveredOnAttempt: ctx.attemptNumber,
      configuredFailureThreshold: failUntilAttempt,
      outcome: 'Succeeded after controlled transient failures',
    },
    logs: [
      `Transient failure condition cleared on attempt #${ctx.attemptNumber} (threshold=${failUntilAttempt}).`,
    ],
  };
}

export async function executeTaskHandler(
  jobType: JobType,
  job: JobRecord,
  ctx: TaskHandlerContext,
): Promise<TaskExecutionOutput> {
  switch (jobType) {
    case 'REPORT_GENERATION':
      return handleReportGeneration(job, ctx);
    case 'TEXT_PROCESSING':
      return handleTextProcessing(job, ctx);
    case 'DATA_TRANSFORMATION':
      return handleDataTransformation(job, ctx);
    case 'NOTIFICATION_DELIVERY':
      return handleNotificationDelivery(job, ctx);
    case 'CONTROLLED_FAILURE':
      return handleControlledFailure(job, ctx);
    default:
      throw new Error(`Unsupported job type handler: ${jobType}`);
  }
}

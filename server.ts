import 'dotenv/config';
import express, { type Request, type Response, type NextFunction } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireAdmin, requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  cancelJob,
  countTotalJobs,
  createJobWithIdempotency,
  getDashboardMetrics,
  getJobDetails,
  listExecutionHistory,
  listJobs,
  listWorkers,
  requeueJob,
} from './src/db/queries.ts';
import { workerEngine } from './src/server/workerEngine.ts';
import type { JobPriority, JobStatus, JobType, LogLevel } from './src/shared/types.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const uuidSchema = z.string().uuid();

const createJobSchema = z.object({
  name: z.string().trim().min(2, 'Job name must be at least 2 characters').max(120),
  description: z.string().trim().max(500).optional().default(''),
  jobType: z.enum([
    'REPORT_GENERATION',
    'TEXT_PROCESSING',
    'DATA_TRANSFORMATION',
    'NOTIFICATION_DELIVERY',
    'CONTROLLED_FAILURE',
  ]),
  priority: z.enum(['HIGH', 'NORMAL', 'LOW']).default('NORMAL'),
  maxRetries: z.number().int().min(0).max(10).default(3),
  backoffBaseMs: z.number().int().min(500).max(30_000).default(2000),
  scheduledAt: z.string().datetime().optional().nullable(),
  idempotencyKey: z.string().trim().max(128).optional().nullable(),
  payload: z.record(z.string(), z.unknown()).optional().default({}),
});

const batchDemoSchema = z.object({
  mode: z.enum(['concurrency', 'mixed']).default('concurrency'),
});

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '256kb' }));

  // Basic security headers compatible with AI Studio iframe preview.
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Public health endpoint (no database probe on health checks for scale-to-zero safety).
  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'UP',
      service: 'taskforge',
      runtime: 'node-postgresql',
      timestamp: new Date().toISOString(),
    });
  });

  // Authenticated profile endpoint.
  app.get('/api/auth/me', requireAuth, (req: AuthRequest, res: Response) => {
    workerEngine.markActivity();
    res.json({ user: req.appUser });
  });

  // Dashboard metrics — real PostgreSQL aggregations only.
  app.get('/api/metrics', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      workerEngine.markActivity();
      const metrics = await getDashboardMetrics();
      res.json(metrics);
    } catch (error: unknown) {
      console.error('Metrics error:', error);
      res.status(500).json({ error: 'Unable to load dashboard metrics.' });
    }
  });

  // List jobs with search, filtering, sorting, and pagination.
  app.get('/api/jobs', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      workerEngine.markActivity();
      const query = req.query;
      const validStatuses: JobStatus[] = [
        'PENDING',
        'SCHEDULED',
        'RUNNING',
        'SUCCEEDED',
        'RETRYING',
        'FAILED',
        'CANCELLED',
      ];
      const validPriorities: JobPriority[] = ['HIGH', 'NORMAL', 'LOW'];
      const validTypes: JobType[] = [
        'REPORT_GENERATION',
        'TEXT_PROCESSING',
        'DATA_TRANSFORMATION',
        'NOTIFICATION_DELIVERY',
        'CONTROLLED_FAILURE',
      ];

      const status =
        typeof query.status === 'string' && validStatuses.includes(query.status as JobStatus)
          ? (query.status as JobStatus)
          : undefined;
      const priority =
        typeof query.priority === 'string' && validPriorities.includes(query.priority as JobPriority)
          ? (query.priority as JobPriority)
          : undefined;
      const jobType =
        typeof query.jobType === 'string' && validTypes.includes(query.jobType as JobType)
          ? (query.jobType as JobType)
          : undefined;
      const dlqOnly = query.dlqOnly === 'true';
      const search = typeof query.search === 'string' ? query.search.slice(0, 100) : undefined;
      const page = Number.isFinite(Number(query.page)) ? Number(query.page) : 1;
      const pageSize = Number.isFinite(Number(query.pageSize)) ? Number(query.pageSize) : 20;
      const sortBy =
        query.sortBy === 'priority' ||
        query.sortBy === 'scheduledAt' ||
        query.sortBy === 'status' ||
        query.sortBy === 'duration'
          ? query.sortBy
          : 'createdAt';
      const sortDir = query.sortDir === 'asc' ? 'asc' : 'desc';

      const data = await listJobs({
        search,
        status,
        priority,
        jobType,
        dlqOnly,
        page,
        pageSize,
        sortBy,
        sortDir,
        restrictToUserId: req.appUser?.role === 'ADMIN' ? undefined : req.appUser?.id,
      });
      res.json(data);
    } catch (error: unknown) {
      console.error('List jobs error:', error);
      res.status(500).json({ error: 'Unable to load jobs.' });
    }
  });

  // Submit a new job (with transactional idempotency key deduplication).
  app.post('/api/jobs', requireAuth, async (req: AuthRequest, res: Response) => {
    const parsed = createJobSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }

    try {
      const headerKey =
        typeof req.headers['idempotency-key'] === 'string'
          ? req.headers['idempotency-key']
          : null;
      const idempotencyKey = parsed.data.idempotencyKey || headerKey || null;
      const scheduledAt = parsed.data.scheduledAt ? new Date(parsed.data.scheduledAt) : null;

      const { job, deduplicated } = await createJobWithIdempotency({
        name: parsed.data.name,
        description: parsed.data.description,
        jobType: parsed.data.jobType,
        priority: parsed.data.priority,
        payload: parsed.data.payload,
        idempotencyKey,
        maxRetries: parsed.data.maxRetries,
        backoffBaseMs: parsed.data.backoffBaseMs,
        scheduledAt,
        createdByUserId: req.appUser!.id,
      });

      workerEngine.markActivity();
      res.status(deduplicated ? 200 : 201).json({ job, deduplicated });
    } catch (error: unknown) {
      console.error('Create job error:', error);
      res.status(500).json({ error: 'Unable to submit job.' });
    }
  });

  // Seed / run a real concurrency & fault-tolerance batch (Admin only, executed by real workers!).
  app.post('/api/jobs/batch-demo', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const parsed = batchDemoSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid batch configuration.' });
      return;
    }

    try {
      const userId = req.appUser!.id;
      const batchTag = Date.now().toString(36).slice(-5);
      const specs: Array<{
        name: string;
        description: string;
        jobType: JobType;
        priority: JobPriority;
        maxRetries: number;
        backoffBaseMs: number;
        scheduledOffsetMs?: number;
        payload: Record<string, unknown>;
      }> =
        parsed.data.mode === 'mixed'
          ? [
              {
                name: `Q4 Ledger Summary [${batchTag}]`,
                description: 'High-priority CSV aggregation demonstrating immediate queue preemption.',
                jobType: 'REPORT_GENERATION',
                priority: 'HIGH',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { department: 'Finance Ops', format: 'CSV', rowCount: 4800 },
              },
              {
                name: `Transient Payment Webhook [${batchTag}]`,
                description: 'Fails twice intentionally, then succeeds on attempt #3 via exponential backoff.',
                jobType: 'CONTROLLED_FAILURE',
                priority: 'HIGH',
                maxRetries: 3,
                backoffBaseMs: 1200,
                payload: { failUntilAttempt: 2, failureReason: 'Upstream gateway timeout (503)' },
              },
              {
                name: `Permanent DLQ Fault Demo [${batchTag}]`,
                description: 'Exhausts retry budget and lands in the Dead Letter Queue for inspection.',
                jobType: 'CONTROLLED_FAILURE',
                priority: 'NORMAL',
                maxRetries: 1,
                backoffBaseMs: 1000,
                payload: { failUntilAttempt: 99, failureReason: 'Malformed schema contract (422)' },
              },
              {
                name: `Release Notes Tokenization [${batchTag}]`,
                description: 'Normalizes engineering notes and extracts high-frequency terms.',
                jobType: 'TEXT_PROCESSING',
                priority: 'NORMAL',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: {
                  text: 'TaskForge schedules concurrent background jobs with atomic row locks, automatic retries, lease recovery, and idempotent job submission keys across workers.',
                },
              },
              {
                name: `Telemetry Series Normalize [${batchTag}]`,
                description: 'Scales latency samples and computes mean and median statistics.',
                jobType: 'DATA_TRANSFORMATION',
                priority: 'LOW',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { values: [42, 65, 38, 120, 88, 54, 71, 49, 93], multiplier: 1.25 },
              },
              {
                name: `Scheduled Ops Digest [${batchTag}]`,
                description: 'Deferred execution scheduled 12 seconds in the future.',
                jobType: 'NOTIFICATION_DELIVERY',
                priority: 'LOW',
                maxRetries: 2,
                backoffBaseMs: 1500,
                scheduledOffsetMs: 12_000,
                payload: { channel: 'EMAIL', recipient: 'oncall@taskforge.internal', subject: 'Scheduled Digest' },
              },
            ]
          : [
              {
                name: `Concurrent Report #1 [${batchTag}]`,
                description: 'Parallel SKIP LOCKED batch test item.',
                jobType: 'REPORT_GENERATION',
                priority: 'HIGH',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { department: 'Core API', format: 'JSON', rowCount: 3200 },
              },
              {
                name: `Concurrent Report #2 [${batchTag}]`,
                description: 'Parallel SKIP LOCKED batch test item.',
                jobType: 'REPORT_GENERATION',
                priority: 'HIGH',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { department: 'Billing', format: 'CSV', rowCount: 2600 },
              },
              {
                name: `Concurrent Transform #3 [${batchTag}]`,
                description: 'Parallel SKIP LOCKED batch test item.',
                jobType: 'DATA_TRANSFORMATION',
                priority: 'NORMAL',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { values: [12, 24, 36, 48, 60, 72], multiplier: 1.5 },
              },
              {
                name: `Concurrent Text #4 [${batchTag}]`,
                description: 'Parallel SKIP LOCKED batch test item.',
                jobType: 'TEXT_PROCESSING',
                priority: 'NORMAL',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { text: 'Concurrent workers claim distinct PostgreSQL rows using SELECT FOR UPDATE SKIP LOCKED.' },
              },
              {
                name: `Concurrent Notify #5 [${batchTag}]`,
                description: 'Parallel SKIP LOCKED batch test item.',
                jobType: 'NOTIFICATION_DELIVERY',
                priority: 'LOW',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { channel: 'SLACK', recipient: '#taskforge-alerts', subject: 'Batch Complete' },
              },
              {
                name: `Concurrent Notify #6 [${batchTag}]`,
                description: 'Parallel SKIP LOCKED batch test item.',
                jobType: 'NOTIFICATION_DELIVERY',
                priority: 'LOW',
                maxRetries: 2,
                backoffBaseMs: 1500,
                payload: { channel: 'EMAIL', recipient: 'team@taskforge.internal', subject: 'Job Summary' },
              },
            ];

      const created = [];
      for (const spec of specs) {
        const scheduledAt = spec.scheduledOffsetMs
          ? new Date(Date.now() + spec.scheduledOffsetMs)
          : new Date();
        const { job } = await createJobWithIdempotency({
          name: spec.name,
          description: spec.description,
          jobType: spec.jobType,
          priority: spec.priority,
          maxRetries: spec.maxRetries,
          backoffBaseMs: spec.backoffBaseMs,
          scheduledAt,
          payload: spec.payload,
          createdByUserId: userId,
        });
        created.push(job);
      }

      workerEngine.markActivity();
      res.status(201).json({ jobs: created, count: created.length });
    } catch (error: unknown) {
      console.error('Batch demo submission error:', error);
      res.status(500).json({ error: 'Failed to enqueue demonstration batch.' });
    }
  });

  // Fetch single job detail + attempts + logs.
  app.get('/api/jobs/:id', requireAuth, async (req: AuthRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier format.' });
      return;
    }

    try {
      const details = await getJobDetails(idCheck.data);
      if (!details) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }
      if (
        req.appUser?.role !== 'ADMIN' &&
        details.job.createdByUserId !== req.appUser?.id
      ) {
        res.status(403).json({ error: 'Forbidden: You do not have access to this job.' });
        return;
      }
      res.json(details);
    } catch (error: unknown) {
      console.error('Job detail error:', error);
      res.status(500).json({ error: 'Unable to load job details.' });
    }
  });

  // Cancel eligible job.
  app.post('/api/jobs/:id/cancel', requireAuth, async (req: AuthRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier format.' });
      return;
    }

    try {
      const details = await getJobDetails(idCheck.data);
      if (!details) {
        res.status(404).json({ error: 'Job not found.' });
        return;
      }
      if (
        req.appUser?.role !== 'ADMIN' &&
        details.job.createdByUserId !== req.appUser?.id
      ) {
        res.status(403).json({ error: 'Forbidden: Only the owner or an admin can cancel this job.' });
        return;
      }

      const result = await cancelJob(idCheck.data, req.appUser!.email);
      if ('error' in result) {
        res.status(result.code).json({ error: result.error });
        return;
      }
      workerEngine.markActivity();
      res.json({ job: result });
    } catch (error: unknown) {
      console.error('Cancel job error:', error);
      res.status(500).json({ error: 'Unable to cancel job.' });
    }
  });

  // Requeue FAILED / DLQ / CANCELLED job (Admin only).
  app.post('/api/jobs/:id/requeue', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ error: 'Invalid job identifier format.' });
      return;
    }

    try {
      const result = await requeueJob(idCheck.data, req.appUser!.email);
      if ('error' in result) {
        res.status(result.code).json({ error: result.error });
        return;
      }
      workerEngine.markActivity();
      res.json({ job: result });
    } catch (error: unknown) {
      console.error('Requeue job error:', error);
      res.status(500).json({ error: 'Unable to requeue job.' });
    }
  });

  // Workers monitoring & fault-recovery controls.
  app.get('/api/workers', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      workerEngine.markActivity();
      await workerEngine.ensureWorkersRegistered();
      const workers = await listWorkers();
      res.json({ workers });
    } catch (error: unknown) {
      console.error('List workers error:', error);
      res.status(500).json({ error: 'Unable to load workers.' });
    }
  });

  app.post('/api/workers/:id/crash', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const workerId = String(req.params.id);
    if (!/^worker-node-\d+$/.test(workerId)) {
      res.status(400).json({ error: 'Invalid worker ID.' });
      return;
    }
    const ok = await workerEngine.simulateCrash(workerId);
    if (!ok) {
      res.status(404).json({ error: 'Worker not found.' });
      return;
    }
    res.json({ status: 'CRASHED', workerId });
  });

  app.post('/api/workers/:id/restart', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const workerId = String(req.params.id);
    if (!/^worker-node-\d+$/.test(workerId)) {
      res.status(400).json({ error: 'Invalid worker ID.' });
      return;
    }
    const ok = await workerEngine.restartWorker(workerId);
    if (!ok) {
      res.status(404).json({ error: 'Worker not found.' });
      return;
    }
    res.json({ status: 'IDLE', workerId });
  });

  app.post('/api/workers/:id/pause', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
    const workerId = String(req.params.id);
    if (!/^worker-node-\d+$/.test(workerId)) {
      res.status(400).json({ error: 'Invalid worker ID.' });
      return;
    }
    const ok = await workerEngine.pauseWorker(workerId);
    if (!ok) {
      res.status(404).json({ error: 'Worker not found.' });
      return;
    }
    res.json({ status: 'STOPPED', workerId });
  });

  app.post('/api/workers/recover-leases', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
    const recoveredCount = await workerEngine.runRecoverySweepNow();
    res.json({ recoveredCount });
  });

  // Global execution log feed.
  app.get('/api/history', requireAuth, async (req: AuthRequest, res: Response) => {
    try {
      workerEngine.markActivity();
      const level =
        req.query.level === 'INFO' || req.query.level === 'WARN' || req.query.level === 'ERROR'
          ? (req.query.level as LogLevel)
          : undefined;
      const limit = Number.isFinite(Number(req.query.limit)) ? Number(req.query.limit) : 120;
      const logs = await listExecutionHistory(limit, level);
      res.json({ logs });
    } catch (error: unknown) {
      console.error('Execution history error:', error);
      res.status(500).json({ error: 'Unable to load execution history.' });
    }
  });

  // Quick check endpoint for empty-state onboarding.
  app.get('/api/meta/status', requireAuth, async (_req: AuthRequest, res: Response) => {
    try {
      const totalJobs = await countTotalJobs();
      res.json({ totalJobs });
    } catch (error: unknown) {
      console.error('Meta status error:', error);
      res.status(500).json({ error: 'Unable to load metadata.' });
    }
  });

  // Mount Vite middleware in development or serve built dist/ in production.
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Centralized Express error handler.
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled server error:', err);
    res.status(500).json({ error: 'An unexpected server error occurred.' });
  });

  const port = Number(process.env.PORT ?? 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`TaskForge server listening on http://0.0.0.0:${port}`);
    workerEngine.start();
  });

  const shutdown = () => {
    workerEngine.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void startServer();

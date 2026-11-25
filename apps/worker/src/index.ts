import { EXECUTION_QUEUE, type ExecutionOutcome } from '@synclab/shared';
import { Worker } from 'bullmq';
import Docker from 'dockerode';
import { pino } from 'pino';
import { loadWorkerConfig } from './config.js';
import { Executor, maxJobMs } from './execute.js';
import { WorkerMetrics } from './metrics.js';
import { reapOrphans } from './sandbox/reaper.js';
import { Sandbox } from './sandbox/sandbox.js';

/** Extra time on top of the longest job before a lock or container counts as abandoned. */
const JOB_SLACK_MS = 30_000;

async function main(): Promise<void> {
  const config = loadWorkerConfig();
  const log = pino({ level: config.LOG_LEVEL, base: { service: 'worker' } });
  // DOCKER_HOST (e.g. tcp://docker-proxy:2375) is read by docker-modem; unset means the local socket.
  const docker = new Docker();
  await docker.ping();
  log.info('worker connected to docker');

  const executor = new Executor(new Sandbox(docker), config);
  const metrics = new WorkerMetrics();
  const metricsServer = metrics.listen(config.METRICS_PORT);
  const longest = maxJobMs(config) + JOB_SLACK_MS;

  const reap = async () => {
    try {
      const removed = await reapOrphans(docker, longest);
      if (removed > 0) {
        metrics.reaped.inc(removed);
        log.warn({ removed }, 'removed orphaned sandbox containers');
      }
    } catch (err) {
      log.error({ err }, 'orphan reaper failed');
    }
  };
  await reap();
  const reaper = setInterval(() => void reap(), config.REAPER_INTERVAL_MS);

  const worker = new Worker<unknown, ExecutionOutcome>(
    EXECUTION_QUEUE,
    async (job) => {
      metrics.active.inc();
      try {
        const outcome = await executor.execute(job.id ?? 'unknown', job.data);
        const language = (job.data as { language?: unknown }).language;
        metrics.record(typeof language === 'string' ? language : 'unknown', outcome);
        log.info(
          { jobId: job.id, status: outcome.status, durationMs: outcome.durationMs },
          'job finished',
        );
        return outcome;
      } catch (err) {
        metrics.failures.inc();
        throw err;
      } finally {
        metrics.active.dec();
      }
    },
    {
      connection: { url: config.REDIS_URL, maxRetriesPerRequest: null },
      concurrency: config.WORKER_CONCURRENCY,
      // The lock must outlive the longest job, or BullMQ would hand it to another worker mid-run.
      lockDuration: longest,
      // A job whose worker died is failed, not retried: running someone's program twice is worse
      // than asking them to press Run again.
      maxStalledCount: 0,
    },
  );
  worker.on('failed', (job, err) => {
    log.error({ jobId: job?.id, err }, 'job failed');
  });
  worker.on('error', (err) => {
    log.error({ err }, 'worker error');
  });
  await worker.waitUntilReady();
  log.info({ concurrency: config.WORKER_CONCURRENCY }, 'worker ready');

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    log.info({ signal }, 'worker shutting down; finishing running jobs');
    clearInterval(reaper);
    const force = setTimeout(() => process.exit(1), longest);
    force.unref();
    await worker.close();
    metricsServer?.close();
    process.exit(0);
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

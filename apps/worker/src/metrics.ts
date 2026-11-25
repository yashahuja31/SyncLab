import { createServer, type Server } from 'node:http';
import type { ExecutionOutcome } from '@synclab/shared';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

/** Prometheus metrics for the worker, served on METRICS_PORT inside the backend network. */
export class WorkerMetrics {
  readonly registry = new Registry();
  private readonly results = new Counter({
    name: 'synclab_executions_total',
    help: 'Finished runs by language and outcome.',
    labelNames: ['language', 'status'] as const,
    registers: [this.registry],
  });
  private readonly duration = new Histogram({
    name: 'synclab_execution_duration_seconds',
    help: 'Wall-clock time of programs that ran (excludes compile and queue time).',
    labelNames: ['language'] as const,
    buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 20],
    registers: [this.registry],
  });
  readonly failures = new Counter({
    name: 'synclab_execution_failures_total',
    help: 'Jobs that failed for infrastructure reasons (Docker errors), not because of the program.',
    registers: [this.registry],
  });
  readonly reaped = new Counter({
    name: 'synclab_sandbox_containers_reaped_total',
    help: 'Orphaned sandbox containers removed by the reaper.',
    registers: [this.registry],
  });
  readonly active = new Gauge({
    name: 'synclab_executions_active',
    help: 'Jobs this worker is running now.',
    registers: [this.registry],
  });

  constructor() {
    collectDefaultMetrics({ register: this.registry, prefix: 'synclab_worker_' });
  }

  record(language: string, outcome: ExecutionOutcome): void {
    this.results.inc({ language, status: outcome.status });
    if (outcome.durationMs !== null) this.duration.observe({ language }, outcome.durationMs / 1000);
  }

  /** Port 0 disables the endpoint. */
  listen(port: number): Server | null {
    if (port === 0) return null;
    const server = createServer((req, res) => {
      if (req.url !== '/metrics') {
        res.writeHead(404).end();
        return;
      }
      void this.registry.metrics().then((body) => {
        res.writeHead(200, { 'content-type': this.registry.contentType }).end(body);
      });
    });
    server.listen(port);
    return server;
  }
}

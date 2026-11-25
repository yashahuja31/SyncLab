import type { FastifyInstance } from 'fastify';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';
import type { SyncStats } from '../modules/sync/sync-server.js';

/**
 * Prometheus metrics for the API. Served at `GET /metrics` on the server port, which the reverse
 * proxy does not forward: only the internal network (or a scraper next to it) can read them.
 */
export class ServerMetrics {
  readonly registry = new Registry();
  readonly httpRequests = new Counter({
    name: 'synclab_http_requests_total',
    help: 'HTTP requests by method, route and status code.',
    labelNames: ['method', 'route', 'status'] as const,
    registers: [this.registry],
  });
  readonly httpDuration = new Histogram({
    name: 'synclab_http_request_duration_seconds',
    help: 'HTTP request duration by route.',
    labelNames: ['method', 'route'] as const,
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5],
    registers: [this.registry],
  });
  readonly executionsQueued = new Counter({
    name: 'synclab_executions_queued_total',
    help: 'Runs accepted into the queue, by language.',
    labelNames: ['language'] as const,
    registers: [this.registry],
  });
  readonly executionsRefused = new Counter({
    name: 'synclab_executions_refused_total',
    help: 'Run requests refused by admission limits, by reason.',
    labelNames: ['reason'] as const,
    registers: [this.registry],
  });
  readonly executionResults = new Counter({
    name: 'synclab_execution_results_seen_total',
    help: 'Finished runs pushed to rooms by this instance, by status (each instance counts its own).',
    labelNames: ['status'] as const,
    registers: [this.registry],
  });

  constructor(stats: () => SyncStats) {
    collectDefaultMetrics({ register: this.registry, prefix: 'synclab_server_' });
    const registers = [this.registry];
    new Gauge({
      name: 'synclab_rooms_loaded',
      help: 'Room documents held in memory.',
      registers,
      collect() {
        this.set(stats().activeRooms);
      },
    });
    new Gauge({
      name: 'synclab_websocket_connections',
      help: 'Open WebSocket connections by channel.',
      labelNames: ['channel'] as const,
      registers,
      collect() {
        const s = stats();
        this.set({ channel: 'sync' }, s.syncConnections);
        this.set({ channel: 'events' }, s.eventsConnections);
      },
    });
  }

  /** Count every request by its route pattern (never the raw URL, which would explode labels). */
  instrument(app: FastifyInstance): void {
    app.addHook('onResponse', async (req, reply) => {
      const route = req.routeOptions.url ?? 'unmatched';
      this.httpRequests.inc({ method: req.method, route, status: String(reply.statusCode) });
      this.httpDuration.observe({ method: req.method, route }, reply.elapsedTime / 1000);
    });
    app.get('/metrics', { schema: { hide: true } }, async (_req, reply) => {
      void reply.header('content-type', this.registry.contentType);
      return this.registry.metrics();
    });
  }
}

import { randomUUID } from 'node:crypto';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.js';
import { registerHealthRoutes, type ReadinessCheck } from './routes/health.js';

export type AppDeps = {
  config: Config;
  readinessChecks: ReadinessCheck[];
};

export type BuiltApp = { app: FastifyInstance; markShuttingDown: () => void };

const REQUEST_ID_PATTERN = /^[\w-]{8,64}$/;

export async function buildApp(deps: AppDeps): Promise<BuiltApp> {
  const { config } = deps;
  let shuttingDown = false;

  const app = Fastify({
    logger: {
      level: config.logLevel,
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      ...(config.env === 'development'
        ? { transport: { target: 'pino-pretty', options: { translateTime: 'HH:MM:ss' } } }
        : {}),
    },
    genReqId: (req) => {
      const incoming = req.headers['x-request-id'];
      return typeof incoming === 'string' && REQUEST_ID_PATTERN.test(incoming)
        ? incoming
        : randomUUID();
    },
    trustProxy: config.trustProxy,
    bodyLimit: config.bodyLimitBytes,
  });

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  registerHealthRoutes(app, deps.readinessChecks, () => shuttingDown);

  await app.ready();
  return {
    app,
    markShuttingDown: () => {
      shuttingDown = true;
    },
  };
}

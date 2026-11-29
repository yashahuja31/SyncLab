import { randomUUID } from 'node:crypto';
import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import Fastify, { type FastifyBaseLogger, type FastifyError, type FastifyInstance } from 'fastify';
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type { Config } from './config.js';
import type { ControlBus } from './lib/control-bus.js';
import type { Db } from './lib/db.js';
import { AppError } from './lib/errors.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { AuthService } from './modules/auth/auth.service.js';
import { createAccessTokenService, type AccessTokenService } from './modules/auth/tokens.js';
import { roomsRoutes } from './modules/rooms/rooms.routes.js';
import { RoomsService } from './modules/rooms/rooms.service.js';
import { YjsPersistence } from './modules/sync/persistence.js';
import { syncRoutes } from './modules/sync/sync.routes.js';
import { SyncServer, type SyncStats } from './modules/sync/sync-server.js';
import { ServerMetrics } from './lib/metrics.js';
import { executionsRoutes } from './modules/executions/executions.routes.js';
import { terminalRoutes } from './modules/terminal/terminal.routes.js';
import { ExecutionsService } from './modules/executions/executions.service.js';
import { assistantRoutes } from './modules/assistant/assistant.routes.js';
import { AssistantService } from './modules/assistant/assistant.service.js';
import { TicketStore } from './modules/sync/tickets.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { UsersService } from './modules/users/users.service.js';
import { ClerkAccounts, type ClerkGateway } from './modules/auth/clerk.js';
import { createAuthenticate, createTokenResolver } from './plugins/auth.js';
import { registerHealthRoutes, type ReadinessCheck } from './routes/health.js';

export type AppDeps = {
  config: Config;
  db: Db;
  redis: Redis;
  bus: ControlBus;
  readinessChecks: ReadinessCheck[];
  /** Clerk gateway when Clerk sign-in is configured (D25); tests pass a fake. */
  clerk?: ClerkGateway | null;
};

export type Services = {
  tokens: AccessTokenService;
  auth: AuthService;
  users: UsersService;
  rooms: RoomsService;
  tickets: TicketStore;
  sync: SyncServer;
  executions: ExecutionsService;
  assistant: AssistantService;
  clerk: ClerkAccounts | null;
};

export type BuiltApp = { app: FastifyInstance; services: Services; markShuttingDown: () => void };

const REQUEST_ID_PATTERN = /^[\w-]{8,64}$/;

function createServices(deps: AppDeps, log: FastifyBaseLogger, metrics: ServerMetrics): Services {
  const tokens = createAccessTokenService(deps.config.jwtSecret, deps.config.accessTokenTtlSec);
  const auth = new AuthService(deps.db, deps.config, tokens);
  const tickets = new TicketStore(deps.redis, deps.config.wsTicketTtlSec);
  const persistence = new YjsPersistence(deps.db, log);
  const clerk = deps.clerk ? new ClerkAccounts(deps.db, deps.clerk) : null;
  const rooms = new RoomsService(deps.db, deps.config, deps.bus);
  const assistant = new AssistantService(deps.db, rooms, deps.config.aiCredentialsKey);
  const sync = new SyncServer({
    config: deps.config,
    db: deps.db,
    tickets,
    persistence,
    bus: deps.bus,
    log,
  });
  return {
    clerk,
    tickets,
    sync,
    executions: new ExecutionsService({
      config: deps.config,
      db: deps.db,
      redis: deps.redis,
      rooms,
      broadcast: (roomId, event) => {
        sync.events.broadcast(roomId, event);
      },
      log,
      metrics: {
        queued: (language) => {
          metrics.executionsQueued.inc({ language });
        },
        refused: (reason) => {
          metrics.executionsRefused.inc({ reason });
        },
        finished: (status) => {
          metrics.executionResults.inc({ status });
        },
      },
    }),
    assistant,
    tokens,
    auth,
    users: new UsersService(deps.db, auth, deps.bus, clerk),
    rooms,
  };
}

function errorBody(code: string, message: string, details?: { path: string; message: string }[]) {
  return { error: { code, message, ...(details ? { details } : {}) } };
}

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
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);
  app.decorateRequest('userId', '');
  app.decorateRequest('authVia', 'local');

  app.addHook('onSend', async (req, reply) => {
    reply.header('x-request-id', req.id);
  });

  app.setErrorHandler((err: FastifyError, req, reply) => {
    if (err instanceof AppError) {
      if (err.headers) void reply.headers(err.headers);
      return reply.code(err.statusCode).send(errorBody(err.code, err.message, err.details));
    }
    if (hasZodFastifySchemaValidationErrors(err)) {
      const details = err.validation.map((v) => ({
        path: v.instancePath.replace(/^\//, '').replaceAll('/', '.'),
        message: v.message ?? 'Invalid value.',
      }));
      return reply
        .code(400)
        .send(
          errorBody(
            'validation_failed',
            details[0]?.message ?? 'Check the highlighted fields.',
            details,
          ),
        );
    }
    if (err.statusCode === 413) {
      return reply.code(413).send(errorBody('payload_too_large', 'That request is too large.'));
    }
    if (err.statusCode && err.statusCode >= 400 && err.statusCode < 500) {
      return reply.code(err.statusCode).send(errorBody(err.code || 'bad_request', err.message));
    }
    req.log.error({ err }, 'unhandled error');
    return reply
      .code(500)
      .send(errorBody('internal_error', 'Something went wrong on our side. Try again.'));
  });

  app.setNotFoundHandler((_req, reply) =>
    reply.code(404).send(errorBody('not_found', 'There is nothing at this address.')),
  );

  await app.register(fastifyCookie);
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-origin' },
  });
  await app.register(fastifyCors, {
    origin: config.corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PATCH', 'DELETE'],
  });
  await app.register(fastifyRateLimit, {
    global: true,
    max: config.limits.restRatePerMin,
    timeWindow: '1 minute',
    redis: deps.redis,
    nameSpace: 'synclab:rl:',
    errorResponseBuilder: (_req, ctx) =>
      new AppError(
        429,
        'rate_limited',
        'You are doing that too often. Wait a moment and try again.',
        undefined,
        {
          'retry-after': String(Math.ceil(ctx.ttl / 1000)),
        },
      ),
  });

  // The OpenAPI document and Swagger UI list every endpoint and schema. They help in development
  // and are off in production unless API_DOCS=true.
  if (deps.config.apiDocs) {
    await app.register(fastifySwagger, {
      openapi: {
        info: {
          title: 'SyncLab API',
          description:
            'REST API for SyncLab. Real-time sync and room events use WebSockets; see docs/API.md.',
          version: '1.0.0',
        },
        components: {
          securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
        },
        security: [{ bearerAuth: [] }],
      },
      transform: jsonSchemaTransform,
    });
    await app.register(fastifySwaggerUi, { routePrefix: '/docs', staticCSP: true });
  }

  let syncStats: () => SyncStats = () => ({
    activeRooms: 0,
    syncConnections: 0,
    eventsConnections: 0,
  });
  const metrics = new ServerMetrics(() => syncStats());
  metrics.instrument(app);
  const services = createServices(deps, app.log, metrics);
  syncStats = () => services.sync.stats();
  services.sync.attach(app.server);
  app.addHook('preClose', async () => {
    await services.sync.shutdown();
    await services.executions.close();
  });
  const authenticate = createAuthenticate(createTokenResolver(services.tokens, services.clerk));

  registerHealthRoutes(app, deps.readinessChecks, () => shuttingDown);

  await app.register(
    async (api) => {
      await api.register(authRoutes, { prefix: '/auth', auth: services.auth, config });
      await api.register(async (authed) => {
        authed.addHook('preHandler', authenticate);
        await authed.register(usersRoutes, { users: services.users });
        await authed.register(roomsRoutes, { rooms: services.rooms });
        await authed.register(syncRoutes, { rooms: services.rooms, tickets: services.tickets });
        await authed.register(executionsRoutes, {
          executions: services.executions,
          ratePerMin: config.limits.executeRatePerMin,
        });
        await authed.register(assistantRoutes, { assistant: services.assistant });
        await authed.register(terminalRoutes, { rooms: services.rooms, config });
      });
    },
    { prefix: '/api' },
  );

  await app.ready();
  return {
    app,
    services,
    markShuttingDown: () => {
      shuttingDown = true;
    },
  };
}

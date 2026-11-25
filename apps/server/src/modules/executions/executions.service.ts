import { randomUUID } from 'node:crypto';
import {
  EXECUTION_QUEUE,
  ExecutionJobDataSchema,
  ExecutionOutcomeSchema,
  LANGUAGE_LABELS,
  defaultEntry,
  utf8Bytes,
  type Execution,
  type ExecutionJobData,
  type ExecuteRequest,
  type RoomEvent,
} from '@synclab/shared';
import { Job, Queue, QueueEvents } from 'bullmq';
import type { Redis } from 'ioredis';
import type { Config } from '../../config.js';
import type { Db } from '../../lib/db.js';
import { AppError, badRequest, conflict, notFound } from '../../lib/errors.js';
import type { RoomsService } from '../rooms/rooms.service.js';

/** Redis keys for the admission limits; values expire on their own if a release is ever missed. */
const userKey = (userId: string) => `synclab:exec:user:${userId}`;
const roomKey = (roomId: string) => `synclab:exec:room:${roomId}`;
const historyKey = (roomId: string) => `synclab:exec:history:${roomId}`;

/**
 * Admit a job atomically: at most one unfinished job per user and `limit` per room. The room set
 * is a sorted set scored by expiry, so entries left by a lost release age out.
 * Returns 0 (admitted), 1 (user busy) or 2 (room queue full).
 */
const ADMIT = `
local now = tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[2], '-inf', now)
if redis.call('EXISTS', KEYS[1]) == 1 then return 1 end
if redis.call('ZCARD', KEYS[2]) >= tonumber(ARGV[2]) then return 2 end
redis.call('SET', KEYS[1], ARGV[1], 'PX', ARGV[4])
redis.call('ZADD', KEYS[2], now + tonumber(ARGV[4]), ARGV[1])
redis.call('PEXPIRE', KEYS[2], ARGV[4])
return 0
`;

/** Release only if the user key still belongs to this job. */
const RELEASE = `
if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]) end
redis.call('ZREM', KEYS[2], ARGV[1])
return 0
`;

export type ExecutionsDeps = {
  config: Config;
  db: Db;
  redis: Redis;
  rooms: RoomsService;
  /** Push an event to every member of a room connected to this instance. */
  broadcast: (roomId: string, event: RoomEvent) => void;
  log: { warn: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void };
  metrics?: {
    queued: (language: string) => void;
    refused: (reason: 'run_in_progress' | 'room_queue_full') => void;
    finished: (status: string) => void;
  };
};

const RUNNER_FAILED = 'The runner stopped before your program finished. Try running it again.';

export class ExecutionsService {
  private readonly queue: Queue<ExecutionJobData>;
  private readonly events: QueueEvents;
  /** Upper bound on how long a job can hold its admission slot. */
  private readonly slotTtlMs: number;

  constructor(private readonly deps: ExecutionsDeps) {
    const connection = { url: deps.config.redisUrl, maxRetriesPerRequest: null };
    this.queue = new Queue<ExecutionJobData>(EXECUTION_QUEUE, { connection });
    this.events = new QueueEvents(EXECUTION_QUEUE, { connection });
    this.slotTtlMs = deps.config.execution.slotTtlSec * 1000;
    this.events.on('active', ({ jobId }) => {
      void this.push(jobId, 'unfinished');
    });
    this.events.on('completed', ({ jobId }) => {
      void this.finish(jobId);
    });
    this.events.on('failed', ({ jobId }) => {
      void this.finish(jobId);
    });
  }

  async whenReady(): Promise<void> {
    await Promise.all([this.queue.waitUntilReady(), this.events.waitUntilReady()]);
  }

  async close(): Promise<void> {
    await Promise.allSettled([this.events.close(), this.queue.close()]);
  }

  async enqueue(roomId: string, userId: string, input: ExecuteRequest): Promise<{ jobId: string }> {
    await this.deps.rooms.requireRole(roomId, userId, 'editor');
    const { limits } = this.deps.config;
    const stdin = input.stdin ?? '';
    const files = input.files ?? [];
    const projectBytes = files.reduce(
      (sum, f) => sum + utf8Bytes(f.content),
      utf8Bytes(input.source),
    );
    if (projectBytes > limits.maxSourceBytes) {
      throw badRequest(
        files.length > 0
          ? `The project is larger than ${String(Math.round(limits.maxSourceBytes / 1024))} KB.`
          : `The code is larger than ${String(Math.round(limits.maxSourceBytes / 1024))} KB.`,
        'source_too_large',
      );
    }
    if (utf8Bytes(stdin) > limits.maxStdinBytes) {
      throw badRequest(
        `The input is larger than ${String(Math.round(limits.maxStdinBytes / 1024))} KB.`,
        'stdin_too_large',
      );
    }
    const user = await this.deps.db.user.findUniqueOrThrow({
      where: { id: userId },
      select: { displayName: true, avatarColor: true },
    });

    const jobId = randomUUID();
    const admitted = await this.deps.redis.eval(
      ADMIT,
      2,
      userKey(userId),
      roomKey(roomId),
      jobId,
      String(limits.maxQueuedJobsPerRoom),
      String(Date.now()),
      String(this.slotTtlMs),
    );
    if (admitted === 1) {
      this.deps.metrics?.refused('run_in_progress');
      throw conflict('Your previous run is still going. Wait for it to finish.', 'run_in_progress');
    }
    if (admitted === 2) {
      this.deps.metrics?.refused('room_queue_full');
      throw new AppError(
        429,
        'room_queue_full',
        'This room already has several runs waiting. Try again in a moment.',
        undefined,
        { 'retry-after': '5' },
      );
    }

    const data: ExecutionJobData = {
      roomId,
      userId,
      userName: user.displayName,
      userColor: user.avatarColor,
      language: input.language,
      source: input.source,
      stdin,
      entry: input.entry ?? defaultEntry(input.language),
      files,
    };
    const retention = { age: this.deps.config.execution.retentionSec };
    try {
      const job = await this.queue.add('run', data, {
        jobId,
        attempts: 1,
        removeOnComplete: retention,
        removeOnFail: retention,
      });
      await this.deps.redis
        .multi()
        .lpush(historyKey(roomId), jobId)
        .ltrim(historyKey(roomId), 0, this.deps.config.execution.historyLimit - 1)
        .expire(historyKey(roomId), this.deps.config.execution.retentionSec)
        .exec();
      this.deps.broadcast(roomId, {
        type: 'execution',
        execution: this.toExecution(job, 'queued'),
      });
    } catch (err) {
      await this.release(jobId, roomId, userId);
      throw err;
    }
    this.deps.metrics?.queued(input.language);
    void this.deps.rooms.touch(roomId).catch(() => undefined);
    return { jobId };
  }

  async get(jobId: string, userId: string): Promise<Execution> {
    const job = await Job.fromId<ExecutionJobData>(this.queue, jobId);
    const data = job ? ExecutionJobDataSchema.safeParse(job.data) : null;
    if (!job || !data?.success)
      throw notFound('That run has expired or never existed.', 'run_not_found');
    // Hide runs in rooms the caller cannot see: same answer as a missing run.
    await this.deps.rooms.requireRole(data.data.roomId, userId).catch(() => {
      throw notFound('That run has expired or never existed.', 'run_not_found');
    });
    return this.toExecution(job);
  }

  /** Most recent runs in a room, newest first, while they are retained. */
  async list(roomId: string, userId: string): Promise<Execution[]> {
    await this.deps.rooms.requireRole(roomId, userId);
    const ids = await this.deps.redis.lrange(historyKey(roomId), 0, -1);
    const jobs = await Promise.all(ids.map((id) => Job.fromId<ExecutionJobData>(this.queue, id)));
    return jobs
      .filter((j): j is Job<ExecutionJobData> => j !== undefined && j.data.roomId === roomId)
      .map((j) => this.toExecution(j));
  }

  /**
   * Publish a job's current state to its room. For the `active` notice (`unfinished`), a job that
   * has already finished is skipped: its `completed` or `failed` notice publishes the result, once.
   */
  private async push(
    jobId: string,
    when: 'always' | 'unfinished' = 'always',
  ): Promise<Job<ExecutionJobData> | null> {
    const job = await Job.fromId<ExecutionJobData>(this.queue, jobId).catch(() => undefined);
    if (!job) return null;
    if (when === 'unfinished' && job.finishedOn) return job;
    this.deps.broadcast(job.data.roomId, { type: 'execution', execution: this.toExecution(job) });
    return job;
  }

  private async finish(jobId: string): Promise<void> {
    try {
      const job = await this.push(jobId);
      if (!job) return;
      this.deps.metrics?.finished(this.toExecution(job).status);
      await this.release(jobId, job.data.roomId, job.data.userId);
    } catch (err) {
      this.deps.log.error({ err, jobId }, 'could not publish an execution result');
    }
  }

  private async release(jobId: string, roomId: string, userId: string): Promise<void> {
    await this.deps.redis.eval(RELEASE, 2, userKey(userId), roomKey(roomId), jobId);
  }

  private toExecution(job: Job<ExecutionJobData>, forced?: 'queued'): Execution {
    const d = job.data;
    const common = {
      jobId: job.id ?? '',
      roomId: d.roomId,
      language: d.language,
      entry: d.entry ?? defaultEntry(d.language),
      ranBy: { id: d.userId, displayName: d.userName, avatarColor: d.userColor },
      createdAt: new Date(job.timestamp).toISOString(),
    };
    const pending = {
      exitCode: null,
      stdout: '',
      stderr: '',
      truncated: false,
      durationMs: null,
      finishedAt: null,
    };
    if (forced) return { ...common, ...pending, status: forced, message: null };
    const finishedAt = job.finishedOn ? new Date(job.finishedOn).toISOString() : null;
    if (job.finishedOn && job.failedReason) {
      return {
        ...common,
        ...pending,
        status: 'internal_error',
        message: RUNNER_FAILED,
        finishedAt,
      };
    }
    if (job.finishedOn) {
      const outcome = ExecutionOutcomeSchema.safeParse(job.returnvalue);
      if (!outcome.success) {
        return {
          ...common,
          ...pending,
          status: 'internal_error',
          message: RUNNER_FAILED,
          finishedAt,
        };
      }
      return { ...common, ...outcome.data, finishedAt };
    }
    return {
      ...common,
      ...pending,
      status: job.processedOn ? 'running' : 'queued',
      message: job.processedOn ? null : `Waiting for a free ${LANGUAGE_LABELS[d.language]} runner.`,
    };
  }
}

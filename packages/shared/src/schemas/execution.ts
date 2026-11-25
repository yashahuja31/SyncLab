import { z } from 'zod';
import { LANGUAGES } from '../constants.js';

/** BullMQ queue shared by the API (producer) and the worker (consumer). */
export const EXECUTION_QUEUE = 'execution';

/** Statuses a run moves through. The last eight are final. */
export const EXECUTION_STATUSES = [
  'queued',
  'running',
  'success',
  'compile_error',
  'runtime_error',
  'time_limit',
  'memory_limit',
  'output_limit',
  'rejected',
  'internal_error',
] as const;
export type ExecutionStatus = (typeof EXECUTION_STATUSES)[number];

export const FINAL_EXECUTION_STATUSES = EXECUTION_STATUSES.filter(
  (s): s is Exclude<ExecutionStatus, 'queued' | 'running'> => s !== 'queued' && s !== 'running',
);
export type FinalExecutionStatus = (typeof FINAL_EXECUTION_STATUSES)[number];

export const EXECUTION_STATUS_LABELS: Record<ExecutionStatus, string> = {
  queued: 'Queued',
  running: 'Running',
  success: 'Success',
  compile_error: 'Compile error',
  runtime_error: 'Runtime error',
  time_limit: 'Time limit exceeded',
  memory_limit: 'Memory limit exceeded',
  output_limit: 'Output limit exceeded',
  rejected: 'Rejected',
  internal_error: 'Internal error',
};

/** UTF-8 size of a string, as the sandbox will receive it. */
export function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

/**
 * Body of `POST /api/rooms/:id/execute`. The byte limits are configurable on the server, which
 * checks them after parsing; the hard caps here only stop absurd payloads early.
 */
export const ExecuteRequestSchema = z.object({
  language: z.enum(LANGUAGES),
  source: z
    .string()
    .min(1, 'There is no code to run.')
    .max(1024 * 1024),
  stdin: z
    .string()
    .max(1024 * 1024)
    .default(''),
});
export type ExecuteRequest = z.input<typeof ExecuteRequestSchema>;

export const ExecuteResponseSchema = z.object({ jobId: z.string() });
export type ExecuteResponse = z.infer<typeof ExecuteResponseSchema>;

export const JobIdParamsSchema = z.object({ jobId: z.uuid() });

/** What the worker reports when a run finishes. */
export const ExecutionOutcomeSchema = z.object({
  status: z.enum(FINAL_EXECUTION_STATUSES),
  exitCode: z.number().int().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  /** True when stdout or stderr was cut at the output limit. */
  truncated: z.boolean(),
  /** Wall-clock time of the program itself (not compile or queue time). */
  durationMs: z.number().int().nonnegative().nullable(),
  /** One plain sentence for the console, e.g. "Stopped after 10 s." */
  message: z.string().nullable(),
});
export type ExecutionOutcome = z.infer<typeof ExecutionOutcomeSchema>;

/** Payload of a queued job. The worker validates it again before running anything. */
export const ExecutionJobDataSchema = z.object({
  roomId: z.uuid(),
  userId: z.uuid(),
  userName: z.string(),
  userColor: z.number().int(),
  language: z.enum(LANGUAGES),
  source: z.string(),
  stdin: z.string(),
});
export type ExecutionJobData = z.infer<typeof ExecutionJobDataSchema>;

/** One run as shown in the console and history. Source and stdin are not echoed back. */
export const ExecutionSchema = z.object({
  jobId: z.string(),
  roomId: z.uuid(),
  language: z.enum(LANGUAGES),
  status: z.enum(EXECUTION_STATUSES),
  ranBy: z.object({ id: z.uuid(), displayName: z.string(), avatarColor: z.number().int() }),
  exitCode: z.number().int().nullable(),
  stdout: z.string(),
  stderr: z.string(),
  truncated: z.boolean(),
  durationMs: z.number().int().nonnegative().nullable(),
  message: z.string().nullable(),
  createdAt: z.iso.datetime(),
  finishedAt: z.iso.datetime().nullable(),
});
export type Execution = z.infer<typeof ExecutionSchema>;

export const ExecutionListSchema = z.array(ExecutionSchema);

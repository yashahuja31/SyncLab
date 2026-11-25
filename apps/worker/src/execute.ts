import {
  ExecutionJobDataSchema,
  LANGUAGE_FILENAMES,
  LANGUAGE_LABELS,
  type ExecutionOutcome,
  type Language,
} from '@synclab/shared';
import type { WorkerConfig } from './config.js';
import { classifyCompile, classifyRun, rejected } from './sandbox/outcome.js';
import type { ContainerResult, ContainerSpec, SandboxLimits } from './sandbox/sandbox.js';
import { createTar } from './sandbox/tar.js';

/** The part of the sandbox the executor needs; tests substitute a fake. */
export type SandboxPort = {
  imageExists(image: string): Promise<boolean>;
  run(spec: ContainerSpec): Promise<ContainerResult>;
};

/** Largest C++ binary accepted from the compile step. */
const BINARY_LIMIT_BYTES = 32 * 1024 * 1024;
const COMPILER_OUTPUT_LIMIT_BYTES = 64 * 1024;
const TMPFS_MB = 64;
const COMPILE_TMPFS_MB = 256;

export function imageFor(config: WorkerConfig, language: Language): string {
  return `${config.SANDBOX_IMAGE_PREFIX}-${language}:${config.SANDBOX_IMAGE_TAG}`;
}

/** Longest a single job can take, used for BullMQ's lock and the orphan reaper. */
export function maxJobMs(config: WorkerConfig): number {
  return config.COMPILE_TIMEOUT_MS + config.EXECUTION_TIMEOUT_MS;
}

export class Executor {
  private readonly knownImages = new Set<string>();

  constructor(
    private readonly sandbox: SandboxPort,
    private readonly config: WorkerConfig,
  ) {}

  /** Run one job. Program failures are outcomes; only infrastructure failures throw. */
  async execute(jobId: string, data: unknown): Promise<ExecutionOutcome> {
    const parsed = ExecutionJobDataSchema.safeParse(data);
    if (!parsed.success) return rejected('The run request was malformed.');
    const { language, source, stdin } = parsed.data;

    const image = imageFor(this.config, language);
    if (!(await this.hasImage(image))) {
      return rejected(`The ${LANGUAGE_LABELS[language]} runtime is not installed on this server.`);
    }

    const input = Buffer.from(stdin, 'utf8');
    if (language !== 'cpp') {
      const files = createTar([
        { name: LANGUAGE_FILENAMES[language], data: Buffer.from(source, 'utf8') },
        { name: 'input.txt', data: input },
      ]);
      return this.runProgram(jobId, image, [`run-${language}`], files);
    }

    const compiled = await this.sandbox.run({
      jobId,
      image,
      args: ['compile-cpp'],
      input: createTar([{ name: 'main.cpp', data: Buffer.from(source, 'utf8') }]),
      timeoutMs: this.config.COMPILE_TIMEOUT_MS,
      stdoutLimit: BINARY_LIMIT_BYTES,
      stderrLimit: COMPILER_OUTPUT_LIMIT_BYTES,
      combinedLimit: BINARY_LIMIT_BYTES + COMPILER_OUTPUT_LIMIT_BYTES,
      limits: this.limits(this.config.COMPILE_MEMORY_MB, COMPILE_TMPFS_MB),
    });
    const failed = classifyCompile(compiled, {
      timeoutMs: this.config.COMPILE_TIMEOUT_MS,
      memoryMb: this.config.COMPILE_MEMORY_MB,
      outputLimitBytes: COMPILER_OUTPUT_LIMIT_BYTES,
      binaryLimitBytes: BINARY_LIMIT_BYTES,
    });
    if (failed) return failed;
    const files = createTar([
      { name: 'main', data: compiled.stdout, mode: 0o755 },
      { name: 'input.txt', data: input },
    ]);
    const outcome = await this.runProgram(jobId, image, ['run-cpp'], files);
    // Warnings from a successful compile are still useful next to a runtime error.
    const warnings = compiled.stderr.toString('utf8');
    return warnings && outcome.status !== 'success'
      ? { ...outcome, stderr: `${warnings}${outcome.stderr}` }
      : outcome;
  }

  private async runProgram(
    jobId: string,
    image: string,
    args: string[],
    input: Buffer,
  ): Promise<ExecutionOutcome> {
    const limit = this.config.EXECUTION_OUTPUT_LIMIT_BYTES;
    const result = await this.sandbox.run({
      jobId,
      image,
      args,
      input,
      timeoutMs: this.config.EXECUTION_TIMEOUT_MS,
      stdoutLimit: limit,
      stderrLimit: limit,
      combinedLimit: limit,
      limits: this.limits(this.config.EXECUTION_MEMORY_MB, TMPFS_MB),
    });
    return classifyRun(result, {
      timeoutMs: this.config.EXECUTION_TIMEOUT_MS,
      memoryMb: this.config.EXECUTION_MEMORY_MB,
      outputLimitBytes: limit,
    });
  }

  private limits(memoryMb: number, tmpfsMb: number): SandboxLimits {
    return {
      memoryMb,
      cpus: this.config.EXECUTION_CPUS,
      pidsLimit: this.config.EXECUTION_PIDS_LIMIT,
      tmpfsMb,
      runtime: this.config.SANDBOX_RUNTIME,
    };
  }

  private async hasImage(image: string): Promise<boolean> {
    if (this.knownImages.has(image)) return true;
    const exists = await this.sandbox.imageExists(image);
    if (exists) this.knownImages.add(image);
    return exists;
  }
}

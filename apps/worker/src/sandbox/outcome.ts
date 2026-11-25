import type { ExecutionOutcome } from '@synclab/shared';
import type { ContainerResult } from './sandbox.js';

const SIGKILL_EXIT = 137;
const SIGSEGV_EXIT = 139;

export type OutcomeLimits = { timeoutMs: number; memoryMb: number; outputLimitBytes: number };

const seconds = (ms: number) => `${String(Math.round(ms / 100) / 10)} s`;
const kilobytes = (bytes: number) => `${String(Math.round(bytes / 1024))} KB`;

/** Signs that the language runtime gave up for lack of memory before the kernel killed it. */
function runtimeOutOfMemory(stderr: string): boolean {
  return (
    stderr.includes('JavaScript heap out of memory') ||
    /^MemoryError\b/m.test(stderr) ||
    stderr.includes('std::bad_alloc')
  );
}

function text(buf: Buffer): string {
  return buf.toString('utf8');
}

/** Map a finished program container to the outcome shown to users. */
export function classifyRun(r: ContainerResult, limits: OutcomeLimits): ExecutionOutcome {
  const base = {
    exitCode: r.exitCode,
    stdout: text(r.stdout),
    stderr: text(r.stderr),
    truncated: r.outputExceeded,
    durationMs: r.durationMs,
  };
  if (r.outputExceeded) {
    return {
      ...base,
      status: 'output_limit',
      message: `Stopped after printing more than ${kilobytes(limits.outputLimitBytes)} of output.`,
    };
  }
  if (r.timedOut) {
    return {
      ...base,
      status: 'time_limit',
      durationMs: limits.timeoutMs,
      message: `Stopped after ${seconds(limits.timeoutMs)}.`,
    };
  }
  // Without our own kill, SIGKILL comes from the kernel's OOM killer in the container's cgroup.
  if (
    r.oomKilled ||
    r.exitCode === SIGKILL_EXIT ||
    (r.exitCode !== 0 && runtimeOutOfMemory(base.stderr))
  ) {
    return {
      ...base,
      status: 'memory_limit',
      message: `Used more than the ${String(limits.memoryMb)} MB memory limit.`,
    };
  }
  if (r.exitCode === 0) return { ...base, status: 'success', message: null };
  return {
    ...base,
    status: 'runtime_error',
    message:
      r.exitCode === SIGSEGV_EXIT
        ? 'Crashed with a segmentation fault.'
        : r.exitCode === null
          ? 'The program stopped without an exit code.'
          : `Exited with code ${String(r.exitCode)}.`,
  };
}

/**
 * Map the C++ compile container. Returns null when compilation succeeded and the binary (stdout)
 * can be run; otherwise the outcome to report.
 */
export function classifyCompile(
  r: ContainerResult,
  limits: OutcomeLimits & { binaryLimitBytes: number },
): ExecutionOutcome | null {
  const base = {
    exitCode: r.exitCode,
    stdout: '',
    stderr: text(r.stderr),
    truncated: false,
    durationMs: null,
  };
  if (r.timedOut) {
    return {
      ...base,
      status: 'time_limit',
      message: `Compilation took longer than ${seconds(limits.timeoutMs)}.`,
    };
  }
  if (r.oomKilled || r.exitCode === SIGKILL_EXIT) {
    return {
      ...base,
      status: 'memory_limit',
      message: `The compiler used more than the ${String(limits.memoryMb)} MB memory limit.`,
    };
  }
  if (r.outputExceeded) {
    const binaryTooLarge = r.stdout.length >= limits.binaryLimitBytes;
    return {
      ...base,
      status: 'compile_error',
      truncated: !binaryTooLarge,
      message: binaryTooLarge
        ? `The compiled program is larger than ${String(Math.round(limits.binaryLimitBytes / 1024 / 1024))} MB.`
        : 'The compiler printed too much output; showing the beginning.',
    };
  }
  if (r.exitCode !== 0) {
    return { ...base, status: 'compile_error', message: 'The program did not compile.' };
  }
  if (r.stdout.length === 0) {
    return { ...base, status: 'compile_error', message: 'The compiler produced no program.' };
  }
  return null;
}

export function rejected(message: string): ExecutionOutcome {
  return {
    status: 'rejected',
    exitCode: null,
    stdout: '',
    stderr: '',
    truncated: false,
    durationMs: null,
    message,
  };
}

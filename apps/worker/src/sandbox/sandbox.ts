import type { Duplex } from 'node:stream';
import type Docker from 'dockerode';
import { DockerStreamDemuxer, OutputCapture } from './capture.js';

export const SANDBOX_LABEL = 'synclab';
export const SANDBOX_LABEL_VALUE = 'sandbox';
const JOB_LABEL = 'synclab.job';
/** Unprivileged `nobody:nogroup`; the runtime images contain no files owned by it. */
const SANDBOX_USER = '65534:65534';
/** Extra time allowed for Docker itself (attach, wait, inspect) beyond the program's limit. */
const DOCKER_SLACK_MS = 10_000;
const DRAIN_MS = 1_000;
const MB = 1024 * 1024;

export type SandboxLimits = {
  memoryMb: number;
  cpus: number;
  pidsLimit: number;
  tmpfsMb: number;
  /** gVisor (`runsc`) when configured; `runc` is Docker's default runtime. */
  runtime: 'runc' | 'runsc';
};

export type ContainerSpec = {
  jobId: string;
  image: string;
  /** Arguments for the image's runner entrypoint, e.g. `['run-python']`. */
  args: string[];
  /** Tar archive written to the container's stdin, then stdin is closed. */
  input: Buffer;
  timeoutMs: number;
  stdoutLimit: number;
  stderrLimit: number;
  /** Stop the container once stdout and stderr together pass this many bytes. */
  combinedLimit: number;
  limits: SandboxLimits;
};

export type ContainerResult = {
  exitCode: number | null;
  stdout: Buffer;
  stderr: Buffer;
  timedOut: boolean;
  oomKilled: boolean;
  outputExceeded: boolean;
  durationMs: number;
};

/** Docker `create` options for one sandbox container. Exported for tests. */
export function containerOptions(spec: ContainerSpec): Docker.ContainerCreateOptions {
  const memory = spec.limits.memoryMb * MB;
  return {
    Image: spec.image,
    Cmd: spec.args,
    User: SANDBOX_USER,
    WorkingDir: '/tmp',
    Env: ['HOME=/tmp', 'LANG=C.UTF-8', 'PYTHONDONTWRITEBYTECODE=1', 'PYTHONUNBUFFERED=1'],
    AttachStdin: true,
    AttachStdout: true,
    AttachStderr: true,
    OpenStdin: true,
    StdinOnce: true,
    Tty: false,
    NetworkDisabled: true,
    Labels: { [SANDBOX_LABEL]: SANDBOX_LABEL_VALUE, [JOB_LABEL]: spec.jobId },
    HostConfig: {
      NetworkMode: 'none',
      Memory: memory,
      MemorySwap: memory, // no swap on top of the memory limit
      NanoCpus: Math.round(spec.limits.cpus * 1e9),
      PidsLimit: spec.limits.pidsLimit,
      ReadonlyRootfs: true,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges'],
      // Docker mounts tmpfs noexec by default; compiled programs run from here, so it needs exec.
      Tmpfs: { '/tmp': `rw,exec,nosuid,nodev,size=${String(spec.limits.tmpfsMb)}m,mode=1777` },
      Ulimits: [
        { Name: 'nofile', Soft: 256, Hard: 256 },
        { Name: 'core', Soft: 0, Hard: 0 },
      ],
      // Output is captured over attach; keeping container logs would store it a second time.
      LogConfig: { Type: 'none', Config: {} },
      ...(spec.limits.runtime === 'runsc' ? { Runtime: 'runsc' } : {}),
    },
  };
}

function statusCode(waited: unknown): number | null {
  if (typeof waited === 'object' && waited !== null && 'StatusCode' in waited) {
    const code = waited.StatusCode;
    return typeof code === 'number' ? code : null;
  }
  return null;
}

/** The part of docker-modem used to open the stdin connection (dockerode types it as `any`). */
type DialModem = {
  dial(options: object, callback: (err: Error | null, stream: Duplex) => void): void;
};

function isDialModem(modem: unknown): modem is DialModem {
  return (
    typeof modem === 'object' &&
    modem !== null &&
    typeof (modem as { dial?: unknown }).dial === 'function'
  );
}

/**
 * Open a hijacked attach connection for stdin only. `container.attach()` sends its options as a
 * JSON request body, and after the hijack Docker can read those bytes as the start of stdin (seen
 * as an intermittent "invalid tar header checksum"); with `stdin: true` it also never ends the
 * request. This sends the flags in the query string with an empty, ended body (D32).
 */
function attachStdin(container: Docker.Container): Promise<Duplex> {
  const modem: unknown = container.modem;
  if (!isDialModem(modem)) return Promise.reject(new Error('unsupported docker-modem'));
  return new Promise((resolve, reject) => {
    modem.dial(
      {
        path: `/containers/${container.id}/attach?`,
        method: 'POST',
        isStream: true,
        hijack: true,
        openStdin: false,
        file: Buffer.alloc(0),
        statusCodes: { 101: true, 200: true, 404: 'no such container', 500: 'server error' },
        options: { _query: { stream: true, stdin: true }, _body: {} },
      },
      (err, stream) => {
        if (err) reject(err);
        else resolve(stream);
      },
    );
  });
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs one program in a fresh container and always removes the container afterwards. */
export class Sandbox {
  constructor(private readonly docker: Docker) {}

  async imageExists(image: string): Promise<boolean> {
    try {
      await this.docker.getImage(image).inspect();
      return true;
    } catch (err) {
      if ((err as { statusCode?: number }).statusCode === 404) return false;
      throw err;
    }
  }

  async run(spec: ContainerSpec): Promise<ContainerResult> {
    const container = await this.docker.createContainer(containerOptions(spec));
    try {
      return await this.attachAndRun(container, spec);
    } finally {
      await container.remove({ force: true }).catch(() => undefined);
    }
  }

  private async attachAndRun(
    container: Docker.Container,
    spec: ContainerSpec,
  ): Promise<ContainerResult> {
    let timedOut = false;
    let outputExceeded = false;
    let killed = false;
    const kill = () => {
      if (killed) return;
      killed = true;
      void container.kill().catch(() => undefined);
    };
    const stopForOutput = () => {
      outputExceeded = true;
      kill();
    };
    const out = new OutputCapture(spec.stdoutLimit, stopForOutput);
    const err = new OutputCapture(spec.stderrLimit, stopForOutput);
    let combined = 0;
    const counted = (capture: OutputCapture) => (chunk: Buffer) => {
      combined += chunk.length;
      capture.push(chunk);
      if (combined > spec.combinedLimit) stopForOutput();
    };
    const demux = new DockerStreamDemuxer(counted(out), counted(err));

    // Output and input use separate attach connections. Closing the input connection is how the
    // runner sees end-of-input (StdinOnce); on Docker Desktop's named pipe, half-closing a single
    // combined connection also cut off the output.
    const output = await container.attach({ stream: true, stdout: true, stderr: true });
    const drained = new Promise<void>((resolve) => {
      output.on('end', resolve);
      output.on('close', resolve);
      output.on('error', () => {
        resolve();
      });
    });
    output.on('data', (chunk: Buffer) => {
      demux.write(chunk);
    });
    const input = await attachStdin(container);
    input.on('error', () => undefined);

    await container.start();
    const started = performance.now();
    input.end(spec.input);
    const timer = setTimeout(() => {
      timedOut = true;
      kill();
    }, spec.timeoutMs);

    // If Docker never reports the exit, give up so the job fails and the container is removed.
    let deadlineTimer: NodeJS.Timeout | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      deadlineTimer = setTimeout(() => {
        reject(new Error(`container for job ${spec.jobId} did not stop`));
      }, spec.timeoutMs + DOCKER_SLACK_MS);
    });
    let exitCode: number | null;
    try {
      exitCode = statusCode(await Promise.race([container.wait(), deadline]));
    } finally {
      clearTimeout(timer);
      clearTimeout(deadlineTimer);
    }
    const durationMs = Math.round(performance.now() - started);
    await Promise.race([drained, delay(DRAIN_MS)]);
    const info = await container.inspect();

    return {
      exitCode,
      stdout: out.buffer(),
      stderr: err.buffer(),
      timedOut,
      oomKilled: info.State.OOMKilled,
      outputExceeded,
      durationMs,
    };
  }
}

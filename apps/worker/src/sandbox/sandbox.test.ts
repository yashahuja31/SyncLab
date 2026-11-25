import { describe, expect, it, vi } from 'vitest';
import { DockerStreamDemuxer, OutputCapture } from './capture.js';
import { classifyCompile, classifyRun } from './outcome.js';
import { containerOptions, type ContainerResult, type ContainerSpec } from './sandbox.js';
import { createTar, splitPath } from './tar.js';

const limits = { timeoutMs: 10_000, memoryMb: 256, outputLimitBytes: 64 * 1024 };
const result = (over: Partial<ContainerResult> = {}): ContainerResult => ({
  exitCode: 0,
  stdout: Buffer.from(''),
  stderr: Buffer.from(''),
  timedOut: false,
  oomKilled: false,
  outputExceeded: false,
  durationMs: 42,
  ...over,
});

describe('tar writer', () => {
  it('writes ustar headers with checksums, padding and the end marker', () => {
    const tar = createTar([{ name: 'main.py', data: Buffer.from('print(1)\n') }], 0);
    expect(tar.length).toBe(512 + 512 + 1024);
    expect(tar.subarray(0, 7).toString()).toBe('main.py');
    expect(tar.subarray(257, 262).toString()).toBe('ustar');
    expect(tar.subarray(124, 135).toString()).toBe('00000000011'); // 9 bytes, octal
    const stored = parseInt(tar.subarray(148, 154).toString(), 8);
    const header = Buffer.from(tar.subarray(0, 512));
    header.fill(0x20, 148, 156);
    expect(stored).toBe(header.reduce((sum, b) => sum + b, 0));
    expect(tar.subarray(512, 521).toString()).toBe('print(1)\n');
    expect(tar.subarray(1024).every((b) => b === 0)).toBe(true);
  });

  it('records the file mode (the C++ binary must be executable)', () => {
    const tar = createTar([{ name: 'main', data: Buffer.from([1]), mode: 0o755 }], 0);
    expect(tar.subarray(100, 107).toString()).toBe('0000755');
  });

  it('refuses names that could escape the job directory', () => {
    expect(() => createTar([{ name: '../etc/passwd', data: Buffer.alloc(0) }])).toThrow();
    expect(() => createTar([{ name: '/etc/passwd', data: Buffer.alloc(0) }])).toThrow();
    expect(() => createTar([{ name: 'src/../../x', data: Buffer.alloc(0) }])).toThrow();
    expect(() => createTar([{ name: 'a//b', data: Buffer.alloc(0) }])).toThrow();
    expect(() => createTar([{ name: '-rf', data: Buffer.alloc(0) }])).toThrow();
  });

  it('writes folders and nested files', () => {
    const tar = createTar(
      [
        { type: 'dir', name: 'src/lib' },
        { name: 'src/lib/util.py', data: Buffer.from('x') },
      ],
      0,
    );
    expect(tar.subarray(0, 8).toString()).toBe('src/lib/');
    expect(tar[156]).toBe(0x35); // directory
    expect(tar.subarray(100, 107).toString()).toBe('0000755');
    expect(tar.subarray(124, 135).toString()).toBe('00000000000');
    expect(tar.subarray(512, 527).toString()).toBe('src/lib/util.py');
    expect(tar[512 + 156]).toBe(0x30); // regular file
    expect(tar.length).toBe(512 + 512 + 512 + 1024);
  });

  it('puts the start of long paths in the ustar prefix field', () => {
    const folder = `src/${'a'.repeat(60)}/${'b'.repeat(60)}`;
    const tar = createTar([{ name: `${folder}/main.py`, data: Buffer.alloc(0) }], 0);
    const name = `${'b'.repeat(60)}/main.py`;
    expect(tar.subarray(0, name.length).toString()).toBe(name);
    expect(tar.subarray(345, 345 + 64).toString()).toBe(`src/${'a'.repeat(60)}`);
    expect(tar[345 + 64]).toBe(0);
    expect(splitPath('short/name')).toEqual({ prefix: '', name: 'short/name' });
    expect(() => splitPath('x'.repeat(300))).toThrow();
  });
});

describe('output capture and demuxing', () => {
  const frame = (type: number, text: string) => {
    const payload = Buffer.from(text);
    const h = Buffer.alloc(8);
    h[0] = type;
    h.writeUInt32BE(payload.length, 4);
    return Buffer.concat([h, payload]);
  };

  it('splits stdout and stderr frames, including frames split across chunks', () => {
    const out: string[] = [];
    const err: string[] = [];
    const d = new DockerStreamDemuxer(
      (c) => out.push(c.toString()),
      (c) => err.push(c.toString()),
    );
    const all = Buffer.concat([frame(1, 'hello '), frame(2, 'oops'), frame(1, 'world')]);
    d.write(all.subarray(0, 5));
    d.write(all.subarray(5, 20));
    d.write(all.subarray(20));
    expect(out.join('')).toBe('hello world');
    expect(err.join('')).toBe('oops');
  });

  it('keeps output up to the limit and reports the overflow once', () => {
    const onOverflow = vi.fn();
    const c = new OutputCapture(5, onOverflow);
    c.push(Buffer.from('abc'));
    c.push(Buffer.from('defgh'));
    c.push(Buffer.from('more'));
    expect(c.buffer().toString()).toBe('abcde');
    expect(c.truncated).toBe(true);
    expect(onOverflow).toHaveBeenCalledTimes(1);
  });
});

describe('container options', () => {
  const spec: ContainerSpec = {
    jobId: 'job-1',
    image: 'synclab-runtime-python:1.1.0',
    args: ['run-python'],
    input: Buffer.alloc(0),
    timeoutMs: 10_000,
    stdoutLimit: 1,
    stderrLimit: 1,
    combinedLimit: 1,
    limits: { memoryMb: 256, cpus: 0.5, pidsLimit: 64, tmpfsMb: 64, runtime: 'runc' },
  };

  it('applies every required sandbox restriction', () => {
    const o = containerOptions(spec);
    const h = o.HostConfig ?? {};
    expect(o.User).toBe('65534:65534');
    expect(o.NetworkDisabled).toBe(true);
    expect(o.Labels).toMatchObject({ synclab: 'sandbox', 'synclab.job': 'job-1' });
    expect(h.NetworkMode).toBe('none');
    expect(h.Memory).toBe(256 * 1024 * 1024);
    expect(h.MemorySwap).toBe(h.Memory);
    expect(h.NanoCpus).toBe(500_000_000);
    expect(h.PidsLimit).toBe(64);
    expect(h.ReadonlyRootfs).toBe(true);
    expect(h.CapDrop).toEqual(['ALL']);
    expect(h.SecurityOpt).toEqual(['no-new-privileges']);
    expect(h.Tmpfs?.['/tmp']).toContain('exec');
    expect(h.Tmpfs?.['/tmp']).not.toContain('noexec');
    expect(h.Privileged).toBeUndefined();
    expect(h.Binds).toBeUndefined();
    expect(h.Runtime).toBeUndefined();
  });

  it('selects gVisor when configured', () => {
    const o = containerOptions({ ...spec, limits: { ...spec.limits, runtime: 'runsc' } });
    expect(o.HostConfig?.Runtime).toBe('runsc');
  });
});

describe('run outcome', () => {
  it('reports success with output and duration', () => {
    const o = classifyRun(result({ stdout: Buffer.from('hi\n') }), limits);
    expect(o).toMatchObject({ status: 'success', stdout: 'hi\n', durationMs: 42, message: null });
  });

  it('reports a runtime error with stderr and exit code', () => {
    const o = classifyRun(result({ exitCode: 1, stderr: Buffer.from('Traceback') }), limits);
    expect(o).toMatchObject({ status: 'runtime_error', exitCode: 1, stderr: 'Traceback' });
    expect(o.message).toBe('Exited with code 1.');
    expect(classifyRun(result({ exitCode: 139 }), limits).message).toMatch(/segmentation/);
  });

  it('time limit wins over the SIGKILL exit code it causes', () => {
    const o = classifyRun(result({ exitCode: 137, timedOut: true }), limits);
    expect(o).toMatchObject({ status: 'time_limit', durationMs: 10_000 });
    expect(o.message).toBe('Stopped after 10 s.');
  });

  it('detects memory limits from the OOM flag, a SIGKILL we did not send, or the runtime', () => {
    expect(classifyRun(result({ exitCode: 137, oomKilled: true }), limits).status).toBe(
      'memory_limit',
    );
    expect(classifyRun(result({ exitCode: 137 }), limits).status).toBe('memory_limit');
    const node = result({
      exitCode: 134,
      stderr: Buffer.from('FATAL ERROR: JavaScript heap out of memory'),
    });
    expect(classifyRun(node, limits).status).toBe('memory_limit');
    const py = result({ exitCode: 1, stderr: Buffer.from('Traceback ...\nMemoryError\n') });
    expect(classifyRun(py, limits).status).toBe('memory_limit');
  });

  it('reports the output limit with the kept output marked truncated', () => {
    const o = classifyRun(
      result({ exitCode: 137, outputExceeded: true, stdout: Buffer.from('yyy') }),
      limits,
    );
    expect(o).toMatchObject({ status: 'output_limit', truncated: true, stdout: 'yyy' });
    expect(o.message).toContain('64 KB');
  });
});

describe('compile outcome', () => {
  const compileLimits = { ...limits, timeoutMs: 15_000, memoryMb: 512, binaryLimitBytes: 4 };

  it('returns null for a successful compile with a binary', () => {
    expect(classifyCompile(result({ stdout: Buffer.from('ELF') }), compileLimits)).toBeNull();
  });

  it('reports compiler errors from stderr', () => {
    const o = classifyCompile(
      result({ exitCode: 1, stderr: Buffer.from('error: x') }),
      compileLimits,
    );
    expect(o).toMatchObject({ status: 'compile_error', stderr: 'error: x', exitCode: 1 });
  });

  it('reports compile time and memory limits separately from the program limits', () => {
    expect(classifyCompile(result({ timedOut: true, exitCode: 137 }), compileLimits)).toMatchObject(
      {
        status: 'time_limit',
        message: 'Compilation took longer than 15 s.',
      },
    );
    expect(
      classifyCompile(result({ oomKilled: true, exitCode: 137 }), compileLimits)?.message,
    ).toContain('512 MB');
  });

  it('rejects an oversized binary', () => {
    const o = classifyCompile(
      result({ outputExceeded: true, stdout: Buffer.from('ELF!') }),
      compileLimits,
    );
    expect(o).toMatchObject({ status: 'compile_error' });
    expect(o?.message).toContain('larger than');
  });
});

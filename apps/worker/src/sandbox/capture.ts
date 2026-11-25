/** Collects a stream's bytes up to a limit and reports the first time the limit is passed. */
export class OutputCapture {
  private readonly chunks: Buffer[] = [];
  private size = 0;
  private overflowed = false;

  constructor(
    private readonly limit: number,
    private readonly onOverflow: () => void,
  ) {}

  push(chunk: Buffer): void {
    if (this.overflowed) return;
    const room = this.limit - this.size;
    if (chunk.length > room) {
      if (room > 0) this.chunks.push(chunk.subarray(0, room));
      this.size = this.limit;
      this.overflowed = true;
      this.onOverflow();
      return;
    }
    this.chunks.push(chunk);
    this.size += chunk.length;
  }

  get truncated(): boolean {
    return this.overflowed;
  }

  buffer(): Buffer {
    return Buffer.concat(this.chunks);
  }
}

const STDOUT = 1;
const STDERR = 2;
const HEADER = 8;

/**
 * Splits Docker's multiplexed attach stream (non-TTY) into stdout and stderr. Each frame is an
 * 8-byte header (stream type, 3 zero bytes, big-endian payload length) followed by the payload.
 * Frames can arrive split across chunks, so partial data is kept until it is complete.
 */
export class DockerStreamDemuxer {
  private pending: Buffer = Buffer.alloc(0);

  constructor(
    private readonly stdout: (chunk: Buffer) => void,
    private readonly stderr: (chunk: Buffer) => void,
  ) {}

  write(chunk: Buffer): void {
    this.pending = this.pending.length === 0 ? chunk : Buffer.concat([this.pending, chunk]);
    while (this.pending.length >= HEADER) {
      const length = this.pending.readUInt32BE(4);
      if (this.pending.length < HEADER + length) return;
      const type = this.pending[0];
      const payload = this.pending.subarray(HEADER, HEADER + length);
      if (type === STDOUT) this.stdout(payload);
      else if (type === STDERR) this.stderr(payload);
      this.pending = this.pending.subarray(HEADER + length);
    }
  }
}

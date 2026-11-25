/**
 * Minimal POSIX ustar writer. The worker sends each job to its sandbox as one archive on stdin
 * (D32), so it never shares a filesystem path with the container.
 */
export type TarEntry =
  | { type?: 'file'; name: string; data: Uint8Array; mode?: number }
  | { type: 'dir'; name: string; mode?: number };

const BLOCK = 512;
const SANDBOX_ID = 65534;
/** Each path segment is a plain name; checked again here because it ends up on the sandbox's disk. */
const SEGMENT = /^\w[\w.-]*$/;

function writeString(buf: Buffer, value: string, offset: number, length: number): void {
  const bytes = Buffer.from(value, 'utf8');
  if (bytes.length > length) throw new Error(`tar field too long: ${value}`);
  bytes.copy(buf, offset);
}

/** Octal number, zero padded, followed by a NUL, filling `length` bytes. */
function writeOctal(buf: Buffer, value: number, offset: number, length: number): void {
  writeString(buf, value.toString(8).padStart(length - 1, '0'), offset, length - 1);
}

/**
 * Split a path into ustar's `prefix` (155 bytes) and `name` (100 bytes) fields at a slash. Paths
 * are ASCII (see SEGMENT), so characters and bytes are the same.
 */
export function splitPath(path: string): { prefix: string; name: string } {
  if (path.length <= 100) return { prefix: '', name: path };
  for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) {
    if (i <= 155 && path.length - i - 1 <= 100) {
      return { prefix: path.slice(0, i), name: path.slice(i + 1) };
    }
  }
  throw new Error(`tar path too long: ${path}`);
}

function header(entry: TarEntry, mtime: number): Buffer {
  const h = Buffer.alloc(BLOCK);
  if (!entry.name.split('/').every((s) => SEGMENT.test(s)))
    throw new Error(`unsupported tar entry name: ${entry.name}`);
  const dir = entry.type === 'dir';
  const { prefix, name } = splitPath(dir ? `${entry.name}/` : entry.name);
  writeString(h, name, 0, 100);
  writeOctal(h, entry.mode ?? (dir ? 0o755 : 0o644), 100, 8);
  writeOctal(h, SANDBOX_ID, 108, 8);
  writeOctal(h, SANDBOX_ID, 116, 8);
  writeOctal(h, dir ? 0 : entry.data.byteLength, 124, 12);
  writeOctal(h, mtime, 136, 12);
  h.fill(0x20, 148, 156); // checksum is computed with this field set to spaces
  h[156] = dir ? 0x35 : 0x30; // directory or regular file
  writeString(h, 'ustar\0', 257, 6);
  writeString(h, '00', 263, 2);
  writeString(h, prefix, 345, 155);
  let sum = 0;
  for (const byte of h) sum += byte;
  writeString(h, `${sum.toString(8).padStart(6, '0')}\0 `, 148, 8);
  return h;
}

export function createTar(entries: TarEntry[], mtime = Math.floor(Date.now() / 1000)): Buffer {
  const parts: Buffer[] = [];
  for (const entry of entries) {
    parts.push(header(entry, mtime));
    if (entry.type === 'dir') continue;
    parts.push(Buffer.from(entry.data));
    const pad = (BLOCK - (entry.data.byteLength % BLOCK)) % BLOCK;
    if (pad > 0) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(BLOCK * 2)); // end-of-archive marker
  return Buffer.concat(parts);
}

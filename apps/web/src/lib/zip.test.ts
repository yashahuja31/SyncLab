import { describe, expect, it } from 'vitest';
import { crc32, createZip } from './zip';

const encoder = new TextEncoder();

/** Read a stored ZIP back through its central directory, as an unzip tool would. */
function readZip(zip: Uint8Array): { path: string; text: string; crc: number }[] {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  const end = zip.byteLength - 22;
  expect(view.getUint32(end, true)).toBe(0x06054b50);
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const out = [];
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50);
    const crc = view.getUint32(at + 16, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const local = view.getUint32(at + 42, true);
    const path = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength));
    expect(view.getUint32(local, true)).toBe(0x04034b50);
    const dataStart = local + 30 + view.getUint16(local + 26, true);
    const text = new TextDecoder().decode(zip.subarray(dataStart, dataStart + size));
    out.push({ path, text, crc });
    at += 46 + nameLength;
  }
  return out;
}

describe('zip', () => {
  it('computes the standard CRC-32', () => {
    expect(crc32(encoder.encode('hello'))).toBe(0x3610a686);
    expect(crc32(new Uint8Array())).toBe(0);
  });

  it('writes stored entries that read back with their paths, text and checksums', () => {
    const zip = createZip(
      [
        { path: 'room/main.py', data: encoder.encode('print("hi")\n') },
        { path: 'room/lib/ü.txt', data: encoder.encode('ünïcode') },
        { path: 'room/empty.txt', data: new Uint8Array() },
      ],
      new Date(2026, 10, 25, 10, 30, 0),
    );
    const entries = readZip(zip);
    expect(entries.map((e) => [e.path, e.text])).toEqual([
      ['room/main.py', 'print("hi")\n'],
      ['room/lib/ü.txt', 'ünïcode'],
      ['room/empty.txt', ''],
    ]);
    expect(entries[0]?.crc).toBe(crc32(encoder.encode('print("hi")\n')));
  });

  it('writes an empty archive for an empty project', () => {
    expect(readZip(createZip([]))).toEqual([]);
  });
});

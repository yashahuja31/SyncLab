import { opendir, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { join } from 'node:path';

const excluded = new Set(['node_modules', 'dist', 'build', 'coverage', '__pycache__', 'venv']);
export async function projectSources(root) {
  const files = [];
  let bytes = 0;
  let visited = 0;
  let skipped = 0;
  const pending = [''];
  while (pending.length) {
    const parent = pending.pop();
    for await (const entry of await opendir(join(root, parent))) {
      if (++visited > 5000) throw Error('Project contains too many entries to import.');
      if (entry.name.startsWith('.') || excluded.has(entry.name)) continue;
      const path = parent ? parent + '/' + entry.name : entry.name;
      if (entry.isDirectory()) {
        pending.push(path);
        continue;
      }
      if (!entry.isFile()) continue;
      const fd = await open(
        join(root, path),
        constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
      );
      try {
        const stat = await fd.stat();
        if (!stat.isFile() || stat.size > 131072) {
          skipped++;
          continue;
        }
        const data = Buffer.alloc(stat.size + 1);
        const { bytesRead } = await fd.read(data);
        const content = data.subarray(0, bytesRead).toString('utf8');
        if (bytesRead > stat.size || content.includes('\u0000') || content.includes('\ufffd')) {
          skipped++;
          continue;
        }
        bytes += bytesRead;
        if (files.length >= 200 || bytes > 1048576)
          throw Error('Project exceeds the terminal import limit.');
        files.push({ path, content });
      } finally {
        await fd.close();
      }
    }
  }
  return { files, skipped };
}

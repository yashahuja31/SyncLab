import { projectSources } from './export.mjs';
import net from 'node:net';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { spawn } from 'node:child_process';

const root = '/tmp/project';
const snapshot = '/bridge/project.json';
await mkdir(root, { recursive: true });
await mkdir(process.env.HOME, { recursive: true });
let previous = new Map();
let lastVersion = 0;
async function sync() {
  const version = (await stat(snapshot)).mtimeMs;
  if (version === lastVersion) return;
  const files = JSON.parse(await readFile(snapshot, 'utf8'));
  const next = new Map(files.map(({ path, content }) => [path, content]));
  for (const path of previous.keys()) {
    if (!next.has(path)) await rm(join(root, path), { force: true });
  }
  for (const [path, content] of next) {
    if (previous.get(path) === content) continue;
    if (!path.split('/').every((part) => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part)))
      throw Error('Invalid project path');
    const file = join(root, path);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  previous = next;
  lastVersion = version;
}
await sync();
async function watch() {
  try {
    await sync();
  } catch (error) {
    console.error(error.message);
  }
  setTimeout(watch, 1000);
}
void watch();

function pipe(a, b) {
  a.on('error', () => b.destroy());
  b.on('error', () => a.destroy());
  // pipe() drains pending writes on normal EOF. Destroying the peer on a clean
  // close can cut off the tail of a large JavaScript bundle.
  a.on('close', () => {
    if (!a.readableEnded) b.destroy();
  });
  b.on('close', () => {
    if (!b.readableEnded) a.destroy();
  });
  a.pipe(b).pipe(a);
}
net.createServer((peer) => pipe(peer, net.connect('/bridge/npm.sock'))).listen(4873, '127.0.0.1');

const manifests = [...previous.keys()].filter(
  (p) => p === 'package.json' || p.endsWith('/package.json'),
);
const cwd = join(root, manifests.length === 1 ? dirname(manifests[0]) : '');
const shell = spawn('ttyd', ['-W', '-i', 'lo', '-p', '7681', '--', 'sh'], {
  cwd,
  stdio: 'inherit',
});
shell.on('exit', (code) => process.exit(code ?? 1));

// Keep a spare connection at the broker. Once leased, it carries one HTTP or WebSocket
// connection, including its upgrade and response, directly to a loopback server.
function connectLoopback(port, host) {
  return new Promise((resolve) => {
    const socket = net.connect(port, host);
    socket.once('connect', () => resolve(socket));
    socket.once('error', () => {
      socket.destroy();
      resolve(null);
    });
  });
}

const defaultPorts = [5173, 3000, 4173, 8080];
const internalPorts = new Set([4873, 7681]); // npm relay and interactive shell
let detectedPort;
let discovery;

async function findProjectSite() {
  const ports = new Set();
  for (const table of ['/proc/net/tcp', '/proc/net/tcp6']) {
    const rows = await readFile(table, 'utf8').catch(() => '');
    for (const row of rows.trim().split('\n').slice(1)) {
      const [, local, , state] = row.trim().split(/\s+/);
      if (state !== '0A') continue; // LISTEN sockets in this terminal's network namespace
      const port = parseInt(local.split(':')[1], 16);
      if (!internalPorts.has(port) && !defaultPorts.includes(port)) ports.add(port);
    }
  }
  for (const port of ports) {
    for (const host of ['127.0.0.1', '[::1]']) {
      try {
        const response = await fetch('http://' + host + ':' + port + '/', {
          method: 'HEAD',
          headers: { accept: 'text/html', host: 'localhost' },
          redirect: 'manual',
          signal: AbortSignal.timeout(1500),
        });
        if (response.ok && /^text\/html\b/i.test(response.headers.get('content-type') ?? ''))
          return port;
      } catch {
        /* A listener may speak another protocol or have stopped. */
      }
    }
  }
}

async function connectPort(port) {
  return (await connectLoopback(port, '127.0.0.1')) ?? (await connectLoopback(port, '::1'));
}

async function connectSite() {
  for (const port of detectedPort ? [detectedPort, ...defaultPorts] : defaultPorts) {
    const socket = await connectPort(port);
    if (socket) return socket;
  }
  discovery ??= findProjectSite().finally(() => {
    discovery = undefined;
  });
  detectedPort = await discovery;
  return detectedPort ? connectPort(detectedPort) : null;
}

function offer(channel) {
  const peer = net.connect('/bridge/' + channel + '.sock');
  let taken = false;
  peer.on('error', () => {});
  peer.once('close', () => {
    if (!taken) setTimeout(() => offer(channel), 250);
  });
  peer.once('readable', async () => {
    if (peer.readableEnded || peer.destroyed) return;
    taken = true;
    offer(channel);
    if (channel === 'export') {
      peer.resume();
      try {
        peer.end(JSON.stringify(await projectSources(root)));
      } catch {
        peer.end(
          JSON.stringify({ error: 'Could not import project files within the size limits.' }),
        );
      }
      return;
    }
    const backend = channel === 'shell' ? await connectPort(7681) : await connectSite();
    if (backend) {
      if (peer.destroyed) backend.destroy();
      else pipe(peer, backend);
      return;
    }
    peer.resume();
    peer.end(
      'HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\nStart your web server in the project terminal, wait for it to compile, then refresh this page.',
    );
  });
}
// Let ttyd finish binding before the first iframe request leases its bridge.
for (;;) {
  const ready = await connectLoopback(7681, '127.0.0.1');
  if (ready) {
    ready.destroy();
    break;
  }
  await new Promise((resolve) => setTimeout(resolve, 50));
}
offer('shell');
offer('preview');

offer('export');

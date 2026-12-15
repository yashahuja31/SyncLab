import { startPreviewRelay } from './quick-preview.mjs';
import http from 'node:http';
import { randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { bridgePool, listenUnix, publicGateway, registry } from './gateway.mjs';

const secret = process.env.TERMINAL_SECRET;
if (!secret || secret.length < 32)
  throw Error('Set TERMINAL_SECRET to at least 32 random characters.');
const digest = (s) => createHash('sha256').update(s).digest();
const authorized = digest('Bearer ' + secret);
const publicUrl = new URL(process.env.TERMINAL_PUBLIC_URL || 'http://localhost:9471');
if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.pathname !== '/')
  throw Error('Invalid TERMINAL_PUBLIC_URL');
const volume = process.env.BRIDGE_VOLUME;
const image = process.env.TERMINAL_IMAGE;
const sessions = new Map();
const hosts = new Map();
const label = 'synclab.terminal';
const maxAge = 60 * 60_000;

async function docker(path, method = 'GET', body) {
  const res = await fetch('http://docker-proxy:2375/v1.45' + path, {
    method,
    headers: { 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok && !(method === 'DELETE' && res.status === 404)) {
    throw Error(
      'Docker ' +
        method +
        ' ' +
        path.split('?')[0] +
        ': ' +
        String(res.status) +
        ' ' +
        (await res.text()).slice(0, 300),
    );
  }
  if (res.ok && res.status !== 204) {
    const value = await res.text();
    if (value) return JSON.parse(value);
  }
}
function address(pool) {
  const url = new URL(publicUrl);
  url.hostname = randomBytes(20).toString('hex') + '.' + url.hostname;
  hosts.set(url.host, pool);
  return url;
}
function snapshot(dir, files) {
  // Concurrent API requests get distinct staging files. Readers only see complete snapshots.
  const temp = dir + '/snapshot-' + randomBytes(8).toString('hex');
  return writeFile(temp, JSON.stringify(files)).then(() => rename(temp, dir + '/project.json'));
}
async function destroy(session) {
  if (session.closing) return session.closing;
  session.closing = (async () => {
    hosts.delete(session.shellUrl.host);
    hosts.delete(session.previewUrl.host);
    session.relay?.stop();
    session.shell.close();
    session.preview.close();
    session.exportPool.close();
    session.npm.closeAllConnections();
    session.npm.close();
    await docker('/containers/' + session.name + '?force=true&v=true', 'DELETE');
    await rm(session.dir, { recursive: true, force: true });
    sessions.delete(session.user);
  })();
  try {
    await session.closing;
  } catch (err) {
    session.closing = null;
    throw err;
  }
}
async function open(user, room, files) {
  const id = randomBytes(16).toString('hex');
  const dir = '/bridges/' + id;
  const shell = bridgePool(),
    preview = bridgePool();
  const session = {
    id,
    dir,
    user,
    room,
    shell,
    preview,
    exportPool: bridgePool(),
    npm: registry(),
    name: 'synclab-term-' + id,
    shellUrl: address(shell),
    previewUrl: address(preview),
    created: Date.now(),
    seen: Date.now(),
    ready: false,
  };
  sessions.set(user, session);
  try {
    await mkdir(dir, { mode: 0o755 });
    await snapshot(dir, files);
    await Promise.all([
      listenUnix(session.exportPool.server, dir + '/export.sock'),
      listenUnix(shell.server, dir + '/shell.sock'),
      listenUnix(preview.server, dir + '/preview.sock'),
      listenUnix(session.npm, dir + '/npm.sock'),
    ]);
    await docker('/containers/create?name=' + session.name, 'POST', {
      Image: image,
      User: '65534:65534',
      Labels: { [label]: volume },
      Env: [
        'HOME=/tmp/home',
        'TERM=xterm-256color',
        'BROWSER=none',
        'HOST=127.0.0.1',
        'npm_config_registry=http://127.0.0.1:4873',
        'npm_config_replace_registry_host=always',
        'npm_config_audit=false',
        'npm_config_fund=false',
        'npm_config_update_notifier=false',
      ],
      HostConfig: {
        NetworkMode: 'none',
        ExtraHosts: ['localhost:127.0.0.1'],
        ReadonlyRootfs: true,
        CapDrop: ['ALL'],
        Init: true,
        SecurityOpt: ['no-new-privileges'],
        PidsLimit: 128,
        Memory: 1536 * 1024 ** 2,
        MemorySwap: 1536 * 1024 ** 2,
        NanoCpus: 1e9,
        Tmpfs: { '/tmp': 'rw,exec,nosuid,nodev,size=1024m,mode=1777' },
        Ulimits: [
          { Name: 'nofile', Soft: 1024, Hard: 1024 },
          { Name: 'core', Soft: 0, Hard: 0 },
        ],
        LogConfig: { Type: 'json-file', Config: { 'max-size': '1m', 'max-file': '1' } },
        Mounts: [
          {
            Type: 'volume',
            Source: volume,
            Target: '/bridge',
            ReadOnly: true,
            VolumeOptions: { Subpath: id, NoCopy: true },
          },
        ],
        ...(process.env.SANDBOX_RUNTIME === 'runsc' ? { Runtime: 'runsc' } : {}),
      },
    });
    await docker('/containers/' + session.name + '/start', 'POST');
    session.ready = true;
    return session;
  } catch (err) {
    await destroy(session);
    throw err;
  }
}
const reply = (res, code, value) =>
  res
    .writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' })
    .end(JSON.stringify(value));
const control = http.createServer(async (req, res) => {
  if (
    req.method !== 'POST' ||
    !timingSafeEqual(digest(req.headers.authorization || ''), authorized)
  ) {
    reply(res, 403, { message: 'Forbidden' });
    return;
  }
  try {
    const chunks = [];
    let bytes = 0;
    for await (const part of req) {
      bytes += part.length;
      if (bytes > 2 * 1024 ** 2) {
        reply(res, 413, { message: 'Project is too large' });
        return;
      }
      chunks.push(part);
    }
    const { room, user, id, files, remotePreview } = JSON.parse(Buffer.concat(chunks).toString());
    let session = sessions.get(user);
    if (req.url === '/open') {
      if (session && (session.room !== room || !session.ready || session.closing)) {
        reply(res, 409, { message: 'Close your other terminal or retry in a moment.' });
        return;
      }
      if (!session) {
        if (sessions.size >= 3) {
          reply(res, 429, { message: 'All project terminals are in use. Try again shortly.' });
          return;
        }
        session = await open(user, room, files);
      }
    } else {
      if (!session?.ready || session.id !== id || session.room !== room || session.closing) {
        reply(res, 404, { message: 'This terminal session has ended.' });
        return;
      }
      if (req.url === '/export') {
        const socket = await session.exportPool.take();
        socket.setTimeout(5000, () => socket.destroy(new Error('Export timed out')));
        const parts = [];
        let size = 0;
        try {
          socket.write('export');
          for await (const part of socket) {
            size += part.length;
            if (size > 7 * 1024 * 1024) throw Error('Export too large');
            parts.push(part);
          }
          const result = JSON.parse(Buffer.concat(parts).toString());
          if (!Array.isArray(result.files)) throw Error('Invalid terminal export');
          reply(res, 200, result);
        } catch {
          reply(res, 422, { message: 'Terminal import failed. Check project size and retry.' });
        } finally {
          socket.destroy();
        }
        return;
      }
      if (req.url === '/close') {
        await destroy(session);
        reply(res, 200, {});
        return;
      }
      if (req.url === '/sync') await snapshot(session.dir, files);
      else if (req.url !== '/keepalive') {
        reply(res, 404, {});
        return;
      }
    }
    if (
      req.url === '/open' &&
      remotePreview &&
      process.env.TERMINAL_QUICK_PREVIEW === 'true' &&
      (!session.relay || session.relay.failed)
    ) {
      session.relay = startPreviewRelay(session.preview);
    }
    session.seen = Date.now();
    reply(res, 200, {
      id: session.id,
      shellUrl: session.shellUrl.href,
      previewUrl: session.previewUrl.href,
      remotePreviewUrl: session.relay?.url,
      previewStatus: session.relay?.failed ? 'failed' : session.relay ? 'starting' : undefined,
    });
  } catch (error) {
    console.error(error.message);
    reply(res, 503, {
      message: 'The terminal container could not start. Check the terminal broker logs.',
    });
  }
});

// One broker owns this volume. Clean up sessions left by a broker or Docker restart.
const filters = encodeURIComponent(JSON.stringify({ label: [label + '=' + volume] }));
for (const c of await docker('/containers/json?all=true&filters=' + filters))
  await docker('/containers/' + c.Id + '?force=true&v=true', 'DELETE');
for (const name of await readdir('/bridges')) {
  if (/^[a-f0-9]{32}$/.test(name)) await rm('/bridges/' + name, { recursive: true, force: true });
}
setInterval(() => {
  for (const s of sessions.values()) {
    if (Date.now() - s.seen > 90_000 || Date.now() - s.created > maxAge)
      void destroy(s).catch((error) => console.error(error.message));
  }
}, 10_000).unref();
publicGateway((host) => hosts.get(host)).listen(9471, '0.0.0.0');
control.listen(9470, '0.0.0.0');

// The app-origin endpoint carries only the terminal protocol. Project HTML stays on its own origin.
const roomOrigins = new Set(
  (process.env.CORS_ORIGINS || 'http://localhost:8088').split(',').map((value) => value.trim()),
);
publicGateway(
  () => undefined,
  (req) => {
    const token = /^\/terminal-ws\/([a-f0-9]{40})$/.exec(req.url)?.[1];
    if (
      !token ||
      !roomOrigins.has(req.headers.origin) ||
      req.headers['sec-websocket-protocol'] !== 'tty'
    )
      return;
    for (const session of sessions.values()) {
      if (session.ready && !session.closing && session.shellUrl.hostname.split('.')[0] === token)
        return session.shell;
    }
  },
).listen(9472, '0.0.0.0');

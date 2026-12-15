import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { chmod } from 'node:fs/promises';

export async function listenUnix(server, path) {
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(path, resolve);
  });
  await chmod(path, 0o666);
}

// Only anonymous reads of the public registry cross the sandbox boundary. Never pass
// a client-selected hostname, credentials, CONNECT tunnel or redirect destination.
export function registry() {
  let active = 0;
  return http.createServer((req, res) => {
    if (!['GET', 'HEAD'].includes(req.method) || !/^\/(?!\/)/.test(req.url) || active >= 32) {
      res.writeHead(active >= 32 ? 429 : 403).end();
      return;
    }
    active++;
    const upstream = https.request(
      {
        hostname: 'registry.npmjs.org',
        path: req.url,
        method: req.method,
        headers: { accept: req.headers.accept ?? 'application/json' },
        timeout: 30000,
      },
      (reply) => {
        const headers = {};
        for (const name of ['content-type', 'content-length', 'etag', 'cache-control']) {
          if (reply.headers[name]) headers[name] = reply.headers[name];
        }
        res.writeHead(reply.statusCode, headers);
        reply.on('error', () => res.destroy());
        reply.pipe(res);
      },
    );
    res.on('close', () => {
      active--;
      upstream.destroy();
    });
    upstream.on('timeout', () => upstream.destroy());
    upstream.on('error', () => {
      if (!res.headersSent) res.writeHead(502);
      res.end();
    });
    upstream.end();
  });
}

export function bridgePool() {
  const idle = new Set();
  const live = new Set();
  const waiting = new Set();
  let closed = false;
  const server = net.createServer((socket) => {
    if (closed || live.size >= 64) {
      socket.destroy();
      return;
    }
    live.add(socket);
    socket.on('error', () => socket.destroy());
    socket.on('close', () => {
      idle.delete(socket);
      live.delete(socket);
    });
    const next = waiting.values().next().value;
    if (next) next(socket);
    else idle.add(socket);
  });
  return {
    server,
    take() {
      const socket = idle.values().next().value;
      if (socket) {
        idle.delete(socket);
        return Promise.resolve(socket);
      }
      if (closed || waiting.size >= 32) return Promise.reject(new Error('busy'));
      return new Promise((resolve, reject) => {
        const finish = (peer) => {
          clearTimeout(timer);
          waiting.delete(finish);
          if (peer) resolve(peer);
          else reject(new Error('Terminal unavailable'));
        };
        const timer = setTimeout(() => finish(null), 4000);
        waiting.add(finish);
      });
    },
    close() {
      closed = true;
      for (const finish of waiting) finish(null);
      for (const peer of live) peer.destroy();
      server.close();
    },
  };
}

function options(req, socket) {
  const headers = { host: 'localhost', connection: 'close' };
  for (const key of [
    'accept',
    'content-type',
    'content-length',
    'range',
    'if-none-match',
    'upgrade',
    'sec-websocket-key',
    'sec-websocket-version',
    'sec-websocket-protocol',
    'sec-websocket-extensions',
  ]) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }
  if (headers.upgrade) headers.connection = 'upgrade';
  return { method: req.method, path: req.url, headers, createConnection: () => socket };
}

export function publicGateway(find, shellRoute) {
  const web = http.createServer(async (req, res) => {
    const pool = find(req.headers.host);
    if (!pool) {
      res.writeHead(404).end('Session ended');
      return;
    }
    try {
      const socket = await pool.take();
      const upstream = http.request(options(req, socket), (reply) => {
        const headers = {
          'referrer-policy': 'no-referrer',
          'cache-control': 'no-store',
          'origin-agent-cluster': '?1',
          'x-content-type-options': 'nosniff',
          'permissions-policy': 'camera=(), microphone=(), geolocation=()',
        };
        for (const key of [
          'content-type',
          'content-length',
          'content-encoding',
          'content-range',
          'location',
          'etag',
        ]) {
          if (reply.headers[key]) headers[key] = reply.headers[key];
        }
        res.writeHead(reply.statusCode, headers);
        reply.on('error', () => res.destroy());
        reply.pipe(res);
      });
      res.on('close', () => upstream.destroy());
      upstream.on('error', () => {
        if (!res.headersSent) res.writeHead(502);
        res.end();
      });
      req.pipe(upstream);
    } catch {
      if (!res.headersSent) res.writeHead(503);
      res.end('Session is starting. Refresh to retry.');
    }
  });
  web.on('upgrade', async (req, client, head) => {
    client.on('error', () => client.destroy());
    const route = shellRoute?.(req);
    const pool = shellRoute ? route : find(req.headers.host);
    let origin;
    try {
      origin = new URL(req.headers.origin).host;
    } catch {
      /* invalid Origin */
    }
    if (
      !pool ||
      (!shellRoute && origin !== req.headers.host) ||
      req.headers.upgrade?.toLowerCase() !== 'websocket'
    ) {
      client.destroy();
      return;
    }
    try {
      const socket = await pool.take();
      const upstreamOptions = options(req, socket);
      if (shellRoute) upstreamOptions.path = '/ws';
      const request = http.request(upstreamOptions);
      request.on('error', () => client.destroy());
      request.on('response', () => {
        socket.destroy();
        client.destroy();
      });
      request.on('upgrade', (reply, peer, remaining) => {
        const headers = [
          'HTTP/1.1 101 Switching Protocols',
          'Upgrade: websocket',
          'Connection: Upgrade',
        ];
        for (const name of [
          'sec-websocket-accept',
          'sec-websocket-protocol',
          'sec-websocket-extensions',
        ]) {
          if (reply.headers[name]) headers.push(name + ': ' + reply.headers[name]);
        }
        client.write(headers.join('\r\n') + '\r\n\r\n');
        if (remaining.length) client.write(remaining);
        if (head.length) peer.write(head);
        peer.on('error', () => client.destroy());
        peer.on('close', () => client.destroy());
        client.on('close', () => peer.destroy());
        client.pipe(peer).pipe(client);
      });
      client.on('close', () => request.destroy());
      request.end();
    } catch {
      client.destroy();
    }
  });
  return web;
}

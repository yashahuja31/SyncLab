import { spawn } from 'node:child_process';
import { publicGateway } from './gateway.mjs';

// A tunnel forwards one project's HTTP preview. The broker API and shell pool are never targets.
export function startPreviewRelay(pool) {
  let url;
  let child;
  let failed = false;
  let stopped = false;
  const server = publicGateway((host) => (url && host === new URL(url).host ? pool : undefined));
  function stop() {
    stopped = true;
    child?.kill();
    server.close();
    server.closeAllConnections();
  }
  function fail() {
    failed = true;
    url = undefined;
    if (!stopped) stop();
  }
  server.on('error', fail);
  server.listen(0, '127.0.0.1', () => {
    if (stopped) return;
    child = spawn(
      'cloudflared',
      [
        'tunnel',
        '--no-autoupdate',
        '--protocol',
        'http2',
        '--url',
        'http://127.0.0.1:' + server.address().port,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] },
    );
    let tail = '';
    child.stderr.on('data', (chunk) => {
      tail = (tail + chunk).slice(-8192);
      const match = tail.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|\|)/);
      if (match) url = match[0];
    });
    child.on('error', fail);
    child.on('exit', fail);
  });
  return {
    stop,
    get url() {
      return url;
    },
    get failed() {
      return failed;
    },
  };
}

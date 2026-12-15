import { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';

export function InlineShell({ shellUrl }: { shellUrl: string }) {
  const mount = useRef<HTMLDivElement>(null);
  const [attempt, retry] = useState(0);
  const [closed, setClosed] = useState(false);
  useEffect(() => {
    const host = mount.current;
    if (!host) return;
    const term = new Terminal({ fontSize: 13 });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(host);
    const token = new URL(shellUrl).hostname.split('.')[0];
    const url = new URL('/terminal-ws/' + token, location.origin);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url, 'tty');
    socket.binaryType = 'arraybuffer';
    const send = (command: string, value: string) => {
      if (socket.readyState === WebSocket.OPEN)
        socket.send(new TextEncoder().encode(command + value));
    };
    socket.onopen = () => {
      fit.fit();
      socket.send(
        new TextEncoder().encode(
          JSON.stringify({ AuthToken: '', columns: term.cols, rows: term.rows }),
        ),
      );
      term.focus();
    };
    socket.onmessage = ({ data }) => {
      if (!(data instanceof ArrayBuffer)) return;
      const bytes = new Uint8Array(data);
      if (bytes[0] === 48) term.write(bytes.subarray(1));
    };
    socket.onclose = () => setClosed(true);
    term.onData((value) => send('0', value));
    term.onResize(({ cols, rows }) => send('1', JSON.stringify({ columns: cols, rows })));
    const observer = new ResizeObserver(() => {
      if (host.clientWidth && host.clientHeight) fit.fit();
    });
    observer.observe(host);
    return () => {
      observer.disconnect();
      socket.onclose = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.close();
      term.dispose();
    };
  }, [shellUrl, attempt]);
  return (
    <>
      <div aria-label="Terminal shell" className="min-h-0 flex-1" ref={mount} />
      {closed && (
        <button
          onClick={() => {
            setClosed(false);
            retry((n) => n + 1);
          }}
        >
          Reconnect terminal
        </button>
      )}
    </>
  );
}

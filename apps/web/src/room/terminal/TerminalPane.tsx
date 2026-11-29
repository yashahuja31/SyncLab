import { useEffect, useState } from 'react';
import type { ProjectFile } from '@synclab/shared';
import { api, ApiError } from '../../api/client';
import { Button } from '../../components/ui/Button';

type Session = { id: string; shellUrl: string; previewUrl: string };
type Props = { roomId: string; visible: boolean; files: () => ProjectFile[]; hide: () => void };

export function TerminalPane({ roomId, visible, files, hide }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState<'terminal' | 'preview'>('terminal');
  const [previewVersion, setPreviewVersion] = useState(0);
  const [previewOpened, setPreviewOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const url = '/api/rooms/' + roomId + '/terminal';

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      void api(url, {
        method: 'POST',
        body: { action: 'keepalive', id: session.id },
        signal: controller.signal,
      })
        .then(() => {
          setMessage((previous) => (previous.startsWith('Connection lost') ? '' : previous));
        })
        .catch((error: unknown) => {
          if (controller.signal.aborted) return;
          if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
            setSession(null);
            setMessage('Your terminal session has ended.');
          } else setMessage('Connection lost. Reconnecting to the terminal service…');
        });
    }, 25000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [url, session]);

  async function action(name: 'open' | 'sync' | 'close') {
    setBusy(true);
    setMessage('');
    try {
      const result = await api<Session>(url, {
        method: 'POST',
        body: {
          action: name,
          ...(session && { id: session.id }),
          ...(name !== 'close' && { files: files() }),
        },
      });
      if (name === 'open') {
        setSession(result);
        setView('terminal');
        setPreviewOpened(false);
      }
      if (name === 'sync') setMessage('Room files sent to the terminal.');
      if (name === 'close') {
        setSession(null);
        setMessage('Session ended.');
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not reach the terminal.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      aria-label="Project terminal"
      hidden={!visible}
      className="absolute inset-x-2 top-14 bottom-2 z-30 flex flex-col gap-2 rounded-lg border border-separator bg-surface p-3 shadow-3 sm:inset-x-6"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto font-semibold">Project terminal</h2>
        {session && (
          <>
            <Button
              size="sm"
              onClick={() => {
                setView('terminal');
              }}
            >
              Terminal
            </Button>
            <Button
              size="sm"
              onClick={() => {
                setPreviewOpened(true);
                setView('preview');
                setPreviewVersion((v) => v + 1);
              }}
            >
              {view === 'preview' ? 'Refresh preview' : 'Preview'}
            </Button>
            <Button size="sm" disabled={busy} onClick={() => void action('sync')}>
              Sync room files
            </Button>
            <Button size="sm" disabled={busy} onClick={() => void action('close')}>
              End session
            </Button>
          </>
        )}
        <Button size="sm" onClick={hide}>
          Hide
        </Button>
      </div>
      {message && (
        <p role="status" className="text-sm text-fg-secondary">
          {message}
        </p>
      )}
      {session ? (
        <>
          <p className="text-sm text-fg-secondary">
            Run <code>npm install</code>, then the start script from your package.json. Open Preview
            when the server is ready.
          </p>
          <iframe
            title="Terminal shell"
            hidden={view !== 'terminal'}
            src={session.shellUrl}
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin"
            className="w-full min-h-0 flex-1 border-0"
          />
          {previewOpened && (
            <iframe
              key={previewVersion}
              title="Project preview"
              hidden={view !== 'preview'}
              src={session.previewUrl}
              referrerPolicy="no-referrer"
              sandbox="allow-scripts allow-same-origin allow-forms"
              className="w-full min-h-0 flex-1 border-0"
            />
          )}
        </>
      ) : (
        <div className="m-auto max-w-md space-y-3">
          <p>
            Open a private shell with a copy of the room files. Packages and terminal edits last for
            this session.
          </p>
          <Button variant="primary" loading={busy} onClick={() => void action('open')}>
            Start terminal
          </Button>
        </div>
      )}
    </section>
  );
}

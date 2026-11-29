import { useEffect, useState } from 'react';
import type { ProjectFile } from '@synclab/shared';
import { api, ApiError } from '../../api/client';
import { Button } from '../../components/ui/Button';

type Session = { id: string; shellUrl: string; previewUrl: string };
type Props = {
  roomId: string;
  files: () => ProjectFile[];
  onPreviewUrlChange: (url: string | null) => void;
};

export function TerminalPane({ roomId, files, onPreviewUrlChange }: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState<'terminal' | 'preview'>('terminal');
  const [previewVersion, setPreviewVersion] = useState(0);
  const [previewOpened, setPreviewOpened] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const url = '/api/rooms/' + roomId + '/terminal';

  useEffect(() => {
    onPreviewUrlChange(session?.previewUrl ?? null);
    return () => {
      onPreviewUrlChange(null);
    };
  }, [onPreviewUrlChange, session?.previewUrl]);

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
    <section aria-label="Project terminal" className="flex h-full min-h-0 flex-col overflow-auto">
      {session && (
        <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-separator py-1">
          {view === 'preview' && (
            <Button
              size="sm"
              onClick={() => {
                setView('terminal');
              }}
            >
              Back to shell
            </Button>
          )}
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
        </div>
      )}
      {message && (
        <p role="status" className="text-sm text-fg-secondary">
          {message}
        </p>
      )}
      {session ? (
        <>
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
        <div className="flex flex-wrap items-center gap-3 p-2">
          <Button variant="primary" loading={busy} onClick={() => void action('open')}>
            Start terminal
          </Button>
          <p className="text-xs text-fg-secondary">
            Packages and shell edits are kept for this session.
          </p>
        </div>
      )}
    </section>
  );
}

import { InlineShell } from './InlineShell';
import { useEffect, useState } from 'react';
import type { ProjectFile } from '@synclab/shared';
import { api, ApiError } from '../../api/client';
import { Button } from '../../components/ui/Button';

type Session = {
  id: string;
  shellUrl: string;
  previewUrl: string;
  remotePreviewUrl?: string;
  previewStatus?: 'starting' | 'failed';
};
type Props = {
  roomId: string;
  files: () => ProjectFile[];
  onImport: (files: ProjectFile[]) => Promise<number>;
  onOpenPreview: () => void;
  onPreviewUrlChange: (url: string | null) => void;
};

export function TerminalPane({
  roomId,
  files,
  onPreviewUrlChange,
  onOpenPreview,
  onImport,
}: Props) {
  const [session, setSession] = useState<Session | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const url = '/api/rooms/' + roomId + '/terminal';

  const localLinks = Boolean(
    session &&
    new URL(session.shellUrl).hostname.endsWith('.localhost') &&
    !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname),
  );

  const previewUrl = localLinks ? session?.remotePreviewUrl : session?.previewUrl;
  useEffect(() => {
    onPreviewUrlChange(previewUrl ?? null);
    return () => {
      onPreviewUrlChange(null);
    };
  }, [onPreviewUrlChange, previewUrl]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    const timer = setInterval(
      () => {
        void api<Session>(url, {
          method: 'POST',
          body: { action: 'keepalive', id: session.id },
          signal: controller.signal,
        })
          .then((next) => {
            if (
              !controller.signal.aborted &&
              (next.remotePreviewUrl !== session.remotePreviewUrl ||
                next.previewStatus !== session.previewStatus)
            )
              setSession(next);
            setMessage((previous) => (previous.startsWith('Connection lost') ? '' : previous));
          })
          .catch((error: unknown) => {
            if (controller.signal.aborted) return;
            if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
              setSession(null);
              setMessage('Your terminal session has ended.');
            } else setMessage('Connection lost. Reconnecting to the terminal service…');
          });
      },
      localLinks && session.previewStatus === 'starting' && !session.remotePreviewUrl
        ? 3000
        : 25000,
    );
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [url, session, localLinks]);

  async function action(name: 'open' | 'sync' | 'close' | 'export') {
    setBusy(true);
    setMessage('');
    try {
      if (name === 'export' && session) {
        const result = await api<{ files: ProjectFile[]; skipped: number }>(url, {
          method: 'POST',
          body: { action: name, id: session.id },
        });
        const added = await onImport(result.files);
        setMessage('Added ' + added + ' new project files. Existing room files were preserved.');
        return;
      }
      const result = await api<Session>(url, {
        method: 'POST',
        body: {
          action: name,
          ...(name === 'open' && {
            remotePreview: !['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname),
          }),
          ...(session && { id: session.id }),
          ...(name !== 'close' && { files: files() }),
        },
      });
      if (name === 'open') {
        setSession(result);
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
          <Button size="sm" disabled={!previewUrl} onClick={onOpenPreview}>
            Preview
          </Button>
          {localLinks &&
            !previewUrl &&
            (session.previewStatus === 'failed' ? (
              <Button size="sm" disabled={busy} onClick={() => void action('open')}>
                Retry preview
              </Button>
            ) : (
              <span role="status">
                {session.previewStatus
                  ? 'Connecting preview…'
                  : 'Public preview is not configured.'}
              </span>
            ))}
          <Button size="sm" disabled={busy} onClick={() => void action('sync')}>
            Sync room files
          </Button>
          <Button size="sm" disabled={busy} onClick={() => void action('export')}>
            Import new files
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
        localLinks ? (
          <InlineShell shellUrl={session.shellUrl} />
        ) : (
          <iframe
            title="Terminal shell"
            src={session.shellUrl}
            referrerPolicy="no-referrer"
            sandbox="allow-scripts allow-same-origin"
            className="w-full min-h-0 flex-1 border-0"
          />
        )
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

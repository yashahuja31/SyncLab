import { LANGUAGE_LABELS, LANGUAGES } from '@synclab/shared';
import { ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';

const QUESTIONS: { q: string; a: ReactNode }[] = [
  {
    q: 'What do I need to run it?',
    a: (
      <>
        A machine with Docker and Compose. Copy <code className="font-mono">.env.example</code> to{' '}
        <code className="font-mono">.env</code>, set a database password and a secret, and run{' '}
        <code className="font-mono">docker compose up --build</code>. Everything starts together,
        including the sandbox images. HTTPS on your own domain is one setting away.
      </>
    ),
  },
  {
    q: 'Which languages can a room run?',
    a: `${LANGUAGES.map((l) => LANGUAGE_LABELS[l]).join(', ')}. A room can hold a whole project: imports, includes and data files between its files work when it runs.`,
  },
  {
    q: 'Where is our code kept?',
    a: 'In your own Postgres database, on your own server. The app loads nothing from other sites, and nothing is sent anywhere else unless you turn on the optional Clerk sign-in.',
  },
  {
    q: 'Can someone run something harmful?',
    a: 'Every run gets a new container with no network, a read-only filesystem, no special privileges and strict limits on memory, CPU, processes, time and output, and it is removed afterwards. For public installs you can also run programs under gVisor.',
  },
  {
    q: 'What happens if my connection drops?',
    a: 'Keep typing. Your edits stay in the tab, and when the connection returns they merge with everyone else’s without conflicts.',
  },
  {
    q: 'Can people watch without editing?',
    a: 'Yes. Owners can make anyone a viewer. Viewers see every change and every run as it happens, and the server refuses their edits.',
  },
  {
    q: 'What does it cost?',
    a: 'Nothing. SyncLab is open source under the MIT license; you only pay for the server you run it on.',
  },
];

/** Common questions, as native disclosure widgets (keyboard and screen reader support built in). */
export function Faq() {
  return (
    <div className="flex flex-col border-t border-separator">
      {QUESTIONS.map(({ q, a }) => (
        <details key={q} className="group border-b border-separator">
          <summary className="flex cursor-pointer list-none items-center gap-3 py-4 text-sm font-medium text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent-text [&::-webkit-details-marker]:hidden">
            <ChevronRight
              size={16}
              strokeWidth={1.5}
              aria-hidden="true"
              className="shrink-0 text-fg-secondary transition-transform duration-(--dur) group-open:rotate-90"
            />
            {q}
          </summary>
          <p className="fade-swap pb-4 pl-7 text-sm text-fg-secondary">{a}</p>
        </details>
      ))}
    </div>
  );
}

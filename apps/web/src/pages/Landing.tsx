import { ArrowRight } from 'lucide-react';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../api/auth-store';
import { Logo } from '../components/brand/Logo';
import { ThemeToggleButton } from '../components/theme/AppearanceControls';
import { buttonClass } from '../components/ui/button-class';

const STEPS = [
  {
    title: 'Create a room',
    text: 'Pick C++, Python or JavaScript. The room starts with a small program that already runs.',
  },
  {
    title: 'Share the link',
    text: 'Anyone with the invite link joins in one click. Owners decide who can edit and who can only watch.',
  },
  {
    title: 'Write, draw and run together',
    text: 'Everyone types in the same file and sketches on the same board. One click runs the code, and the output appears for the whole room.',
  },
];

/** Defaults from the worker configuration (apps/worker/src/config.ts). */
const LIMITS: [string, string][] = [
  ['Network', 'None. Programs cannot reach the internet or other services.'],
  ['Memory', '256 MB per run (512 MB while compiling C++)'],
  ['CPU', 'Half a core'],
  ['Processes', '64 at most, so fork bombs stop early'],
  ['Time', '10 seconds, then the container is killed'],
  ['Filesystem', 'Read-only, as an unprivileged user with every capability dropped'],
  ['Cleanup', 'A fresh container for every run, removed when it ends'],
];

function Screenshot() {
  return (
    <div className="overflow-hidden rounded-md border border-separator bg-surface shadow-2">
      <img
        src="/screenshots/app-light.png"
        alt="The SyncLab rooms dashboard in light mode, listing shared rooms with their members and last activity"
        width={1440}
        height={900}
        className="block h-auto w-full dark:hidden"
        loading="eager"
        fetchPriority="high"
      />
      <img
        src="/screenshots/app-dark.png"
        alt="The SyncLab rooms dashboard in dark mode"
        width={1440}
        height={900}
        className="hidden h-auto w-full dark:block"
        loading="lazy"
      />
    </div>
  );
}

export default function Landing() {
  const authed = useAuth((s) => s.status === 'authenticated');
  useEffect(() => {
    document.title = 'SyncLab: code, sketch and run together';
  }, []);
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 md:px-8">
        <Logo />
        <nav aria-label="Account" className="flex items-center gap-2">
          <ThemeToggleButton />
          {authed ? (
            <Link to="/rooms" className={buttonClass('primary', 'md')}>
              Open your rooms
            </Link>
          ) : (
            <>
              <Link to="/login" className={buttonClass('ghost', 'md')}>
                Sign in
              </Link>
              <Link to="/register" className={buttonClass('primary', 'md')}>
                Get started
              </Link>
            </>
          )}
        </nav>
      </header>

      <main>
        <section className="mx-auto flex max-w-6xl flex-col gap-10 px-4 pb-16 pt-12 md:px-8 md:pt-20">
          <div className="flex max-w-2xl flex-col gap-5">
            <h1 className="text-2xl font-semibold text-fg md:text-3xl">
              Code, sketch and run together.
            </h1>
            <p className="text-base text-fg-secondary md:text-lg">
              SyncLab is a self-hosted room where your group edits one file in real time, draws on a
              shared whiteboard, and runs the program in a sealed sandbox. Everyone sees the same
              output at the same moment.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link to={authed ? '/rooms' : '/register'} className={buttonClass('primary', 'lg')}>
                {authed ? 'Open your rooms' : 'Create your first room'}
                <ArrowRight size={16} strokeWidth={1.5} />
              </Link>
              {!authed && (
                <Link to="/login" className={buttonClass('secondary', 'lg')}>
                  Sign in
                </Link>
              )}
            </div>
            <p className="text-xs text-fg-secondary">
              MIT licensed · Runs with one docker compose up · C++, Python, JavaScript
            </p>
          </div>
          <Screenshot />
        </section>

        <section aria-labelledby="how" className="border-t border-separator">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-16 md:px-8">
            <h2 id="how" className="text-xl font-semibold text-fg">
              How it works
            </h2>
            <ol className="grid gap-8 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title} className="flex flex-col gap-2">
                  <span className="font-mono text-sm tabular-nums text-accent-text">0{i + 1}</span>
                  <h3 className="text-base font-semibold text-fg">{s.title}</h3>
                  <p className="text-sm text-fg-secondary">{s.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="safe" className="border-t border-separator bg-surface">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:px-8">
            <div className="flex flex-col gap-3">
              <h2 id="safe" className="text-xl font-semibold text-fg">
                Safe by design
              </h2>
              <p className="text-sm text-fg-secondary">
                Running other people’s code is the risky part, so every run gets a fresh,
                locked-down container. The app server never touches Docker; a separate worker does,
                through a proxy that allows only the few calls it needs.
              </p>
              <p className="text-sm text-fg-secondary">
                Viewers cannot change anything, and that is enforced on the server, not just hidden
                in the interface.
              </p>
            </div>
            <dl className="flex flex-col">
              {LIMITS.map(([k, v]) => (
                <div
                  key={k}
                  className="grid grid-cols-[120px_minmax(0,1fr)] gap-4 border-b border-separator py-3 last:border-b-0"
                >
                  <dt className="text-sm font-medium text-fg">{k}</dt>
                  <dd className="text-sm text-fg-secondary">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
      </main>

      <footer className="border-t border-separator">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-8 text-xs text-fg-secondary sm:flex-row sm:items-center sm:justify-between md:px-8">
          <Logo size={18} />
          <p>Self-hosted collaborative coding. MIT licensed.</p>
        </div>
      </footer>
    </div>
  );
}

import { ArrowRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useAuth } from '../api/auth-store';
import { Logo } from '../components/brand/Logo';
import { ThemeToggleButton } from '../components/theme/ThemeToggleButton';
import { buttonClass } from '../components/ui/button-class';
import { useDocumentTitle } from '../lib/title';
import { Faq } from './landing/Faq';
import { LanguageExplorer } from './landing/LanguageExplorer';
import { Numbers } from './landing/Numbers';
import { ProductTour } from './landing/ProductTour';
import { Reveal } from './landing/Reveal';
import { Sketchpad } from './landing/Sketchpad';

/** Delay for a hero element's entrance (class `landing-rise`), in milliseconds after load. */
const rise = (delay: number) => ({ style: { animationDelay: `${String(delay)}ms` } });

/** A landing section's heading and introduction, revealed on scroll. */
function SectionIntro({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children?: ReactNode;
}) {
  return (
    <Reveal className="flex max-w-2xl flex-col gap-2">
      <h2 id={id} className="text-xl font-semibold text-fg">
        {title}
      </h2>
      {children && <p className="text-sm text-fg-secondary">{children}</p>}
    </Reveal>
  );
}

const STEPS = [
  {
    title: 'Create a room',
    text: 'Pick from ten languages, from Python and Java to Go and Rust. The room starts with a small program that already runs.',
  },
  {
    title: 'Share the link',
    text: 'Anyone with the invite link joins in one click. Owners decide who can edit and who can only watch.',
  },
  {
    title: 'Write, draw and run together',
    text: 'Everyone edits the same project and sketches on the same board. One click runs the code, and the output appears for the whole room.',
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
  useDocumentTitle();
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
            <h1 {...rise(0)} className="landing-rise text-2xl font-semibold text-fg md:text-3xl">
              Code, sketch and run together.
            </h1>
            <p {...rise(80)} className="landing-rise text-base text-fg-secondary md:text-lg">
              SyncLab is a self-hosted room where your group edits a project in real time, draws on
              a shared whiteboard, and runs the program in a sealed sandbox. Everyone sees the same
              output at the same moment.
            </p>
            <div {...rise(160)} className="landing-rise flex flex-wrap items-center gap-3 pt-1">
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
            <p {...rise(220)} className="landing-rise text-xs text-fg-secondary">
              MIT licensed · Runs with one docker compose up · Ten languages
            </p>
          </div>
          {/* No entrance animation: the screenshot is the largest paint, so it shows at once. */}
          <Screenshot />
        </section>

        <section aria-labelledby="how" className="border-t border-separator">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-16 md:px-8">
            <h2 id="how" className="text-xl font-semibold text-fg">
              How it works
            </h2>
            <ol className="grid gap-8 md:grid-cols-3">
              {STEPS.map((s, i) => (
                <li key={s.title}>
                  <Reveal delay={i * 90} className="flex flex-col gap-2">
                    <span className="font-mono text-sm tabular-nums text-accent-text">
                      0{i + 1}
                    </span>
                    <h3 className="text-base font-semibold text-fg">{s.title}</h3>
                    <p className="text-sm text-fg-secondary">{s.text}</p>
                  </Reveal>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="languages" className="border-t border-separator bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-16 md:px-8">
            <SectionIntro id="languages" title="Start in any of ten languages">
              Pick a language to see the program a new room starts with, then type a name to see
              what it prints.
            </SectionIntro>
            <Reveal delay={80}>
              <LanguageExplorer />
            </Reveal>
          </div>
        </section>

        <section aria-labelledby="tour" className="border-t border-separator">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-16 md:px-8">
            <SectionIntro id="tour" title="A closer look">
              Real screens from a running SyncLab, beyond the editor and the board.
            </SectionIntro>
            <Reveal delay={80}>
              <ProductTour />
            </Reveal>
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
            <Reveal delay={80}>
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
            </Reveal>
          </div>
        </section>

        <section aria-labelledby="sketch" className="border-t border-separator">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:px-8">
            <SectionIntro id="sketch" title="Try the whiteboard">
              Every room has a shared board beside the code, for arrays, pointers, trees and plans.
              Draw on this one to get a feel for it. It is only on your screen: nothing you draw
              here is saved or sent.
            </SectionIntro>
            <Reveal delay={80}>
              <Sketchpad />
            </Reveal>
          </div>
        </section>

        <section aria-labelledby="numbers" className="border-t border-separator bg-surface">
          <div className="mx-auto flex max-w-6xl flex-col gap-8 px-4 py-16 md:px-8">
            <SectionIntro id="numbers" title="Measured, not promised">
              Real-time editing has to feel instant. These figures come from the project’s own
              benchmark, not from estimates.
            </SectionIntro>
            <Reveal delay={80}>
              <Numbers />
            </Reveal>
          </div>
        </section>

        <section aria-labelledby="faq" className="border-t border-separator">
          <div className="mx-auto grid max-w-6xl gap-10 px-4 py-16 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:px-8">
            <SectionIntro id="faq" title="Questions" />
            <Reveal delay={80}>
              <Faq />
            </Reveal>
          </div>
        </section>

        <section aria-labelledby="start" className="border-t border-separator bg-surface">
          <Reveal className="mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 py-16 md:px-8">
            <h2 id="start" className="text-xl font-semibold text-fg">
              Bring your group into one room
            </h2>
            <p className="max-w-2xl text-sm text-fg-secondary">
              Create a room, share the link, and write, draw and run together in a few minutes.
            </p>
            <Link to={authed ? '/rooms' : '/register'} className={buttonClass('primary', 'lg')}>
              {authed ? 'Open your rooms' : 'Create your first room'}
              <ArrowRight size={16} strokeWidth={1.5} />
            </Link>
          </Reveal>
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

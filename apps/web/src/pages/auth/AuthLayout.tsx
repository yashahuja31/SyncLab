import { Code2, PenTool, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '../../components/brand/Logo';
import { ThemeToggleButton } from '../../components/theme/ThemeToggleButton';

const POINTS = [
  {
    icon: Code2,
    title: 'One project, many cursors',
    text: 'Files and folders stay in sync as you type, even after a dropped connection.',
  },
  {
    icon: PenTool,
    title: 'A whiteboard beside the code',
    text: 'Sketch the data structure while you write it.',
  },
  {
    icon: ShieldCheck,
    title: 'Runs in a sealed container',
    text: 'No network, capped memory and time, gone when it finishes.',
  },
];

export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle: ReactNode;
  children: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="grid min-h-dvh bg-canvas lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="flex flex-col px-4 py-6 sm:px-8">
        <div className="flex items-center justify-between">
          <Link to="/" aria-label="SyncLab home">
            <Logo />
          </Link>
          <ThemeToggleButton />
        </div>
        <main className="mx-auto flex w-full max-w-[360px] flex-1 flex-col justify-center gap-8 py-12">
          <div className="flex flex-col gap-1.5">
            <h1 className="text-xl font-semibold text-fg">{title}</h1>
            <p className="text-sm text-fg-secondary">{subtitle}</p>
          </div>
          {children}
          <p className="text-sm text-fg-secondary">{footer}</p>
        </main>
      </div>
      <aside
        className="dot-grid hidden border-l border-separator lg:flex lg:items-center lg:justify-center"
        aria-label="About SyncLab"
      >
        <ul className="flex max-w-md flex-col gap-6 p-12">
          {POINTS.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-4">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-sm border border-separator bg-surface text-fg-secondary shadow-1">
                <Icon size={18} strokeWidth={1.5} aria-hidden="true" />
              </span>
              <div className="flex flex-col gap-0.5">
                <p className="text-sm font-medium text-fg">{title}</p>
                <p className="text-sm text-fg-secondary">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}

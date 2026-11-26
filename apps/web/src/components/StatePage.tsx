import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useDocumentTitle } from '../lib/title';
import { Logo } from './brand/Logo';

/**
 * Full-page system state (not found, no access, room deleted, error). One clear message and at most
 * two actions, primary first.
 */
export function StatePage({
  icon,
  code,
  title,
  children,
  actions,
  withLogo = true,
}: {
  icon: ReactNode;
  code?: string;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  withLogo?: boolean;
}) {
  useDocumentTitle(title);
  return (
    <main className="flex min-h-dvh flex-1 flex-col bg-canvas px-4 py-6 sm:px-8">
      {withLogo && (
        <Link to="/" aria-label="SyncLab home" className="self-start">
          <Logo />
        </Link>
      )}
      <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-5 py-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-md border border-separator bg-surface text-fg-secondary shadow-1">
          {icon}
        </span>
        <div className="flex flex-col gap-2">
          {code && <p className="font-mono text-xs tabular-nums text-fg-secondary">{code}</p>}
          <h1 className="text-xl font-semibold text-fg">{title}</h1>
          <div className="text-sm text-fg-secondary">{children}</div>
        </div>
        <div className="flex flex-wrap justify-center gap-2">{actions}</div>
      </div>
    </main>
  );
}

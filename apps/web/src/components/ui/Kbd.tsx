import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';

export function Kbd({ children, inverted = false }: { children: ReactNode; inverted?: boolean }) {
  return (
    <kbd
      className={cx(
        'inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-xs px-1 font-sans text-2xs font-medium',
        inverted
          ? 'bg-canvas/15 text-canvas'
          : 'border border-separator bg-surface-2 text-fg-secondary',
      )}
    >
      {children}
    </kbd>
  );
}

import { cx } from '../../lib/cx';

type MarkProps = { size?: number; className?: string; tile?: boolean };

/**
 * The SyncLab mark: a tiny editor in code brackets, with two lines of code and a collaborator's
 * caret in the accent color. With `tile`, it sits on the app-icon square (same art as favicon.svg);
 * in dark mode the tile becomes a quiet grey instead of a bright white square.
 */
export function LogoMark({ size = 24, className, tile = false }: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className={cx('shrink-0', className)}
    >
      {tile && <rect width="32" height="32" rx="7.5" className="fill-fg dark:fill-surface-3" />}
      <g
        className={tile ? 'stroke-canvas dark:stroke-fg' : 'stroke-current'}
        strokeWidth="2.25"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10.5 8.5H9.25A2.25 2.25 0 0 0 7 10.75v10.5a2.25 2.25 0 0 0 2.25 2.25h1.25" />
        <path d="M21.5 8.5h1.25A2.25 2.25 0 0 1 25 10.75v10.5a2.25 2.25 0 0 1-2.25 2.25H21.5" />
        <path d="M11.5 13.25h4.5" />
        <path d="M11.5 18.75h8.5" strokeOpacity="0.55" />
      </g>
      <path d="M18.25 10.75v5" stroke="var(--accent)" strokeWidth="2.25" strokeLinecap="round" />
    </svg>
  );
}

export function Logo({ className, size = 22 }: { className?: string; size?: number }) {
  return (
    <span className={cx('inline-flex items-center gap-2 text-fg', className)}>
      <LogoMark size={size} tile />
      <span className="text-[15px] font-semibold tracking-[-0.012em]">SyncLab</span>
    </span>
  );
}

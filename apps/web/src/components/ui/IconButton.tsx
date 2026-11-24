import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { Tooltip } from './Tooltip';

export type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  /** Accessible name; also shown as the tooltip. */
  label: string;
  shortcut?: string[];
  size?: 'sm' | 'md';
  active?: boolean;
  children: ReactNode;
  tooltip?: boolean;
};

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, shortcut, size = 'md', active = false, className, children, tooltip = true, ...rest },
  ref,
) {
  const button = (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      aria-pressed={active || undefined}
      className={cx(
        'inline-flex shrink-0 items-center justify-center rounded-sm text-fg-secondary',
        'transition-colors duration-(--dur-fast) ease-standard hover:bg-fill hover:text-fg active:bg-fill-strong',
        'disabled:pointer-events-none disabled:opacity-45',
        active && 'bg-accent-soft text-accent-text hover:bg-accent-soft hover:text-accent-text',
        size === 'sm' ? 'size-7' : 'size-8',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
  return tooltip ? (
    <Tooltip content={label} shortcut={shortcut}>
      {button}
    </Tooltip>
  ) : (
    button
  );
});

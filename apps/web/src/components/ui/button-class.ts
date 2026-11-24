import { cx } from '../../lib/cx';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANTS: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-fill hover:brightness-110 active:brightness-95 shadow-1',
  secondary:
    'bg-surface text-fg border border-border-strong hover:bg-surface-2 active:bg-surface-3 shadow-1',
  ghost: 'text-fg hover:bg-fill active:bg-fill-strong',
  danger: 'bg-danger-fill text-on-fill hover:brightness-110 active:brightness-95 shadow-1',
};

const SIZES: Record<ButtonSize, string> = {
  sm: 'h-7 px-2 gap-1 text-xs',
  md: 'h-8 px-3 gap-1.5 text-sm',
  lg: 'h-10 px-4 gap-2 text-base',
};

/** Button styling, shared by <Button> and links rendered as buttons. */
export const buttonClass = (variant: ButtonVariant = 'secondary', size: ButtonSize = 'md') =>
  cx(
    'inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-sm font-medium',
    'transition-[background-color,filter,box-shadow,opacity] duration-(--dur-fast) ease-standard',
    'disabled:pointer-events-none disabled:opacity-45',
    VARIANTS[variant],
    SIZES[size],
  );

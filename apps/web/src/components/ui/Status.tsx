import { CircleAlert, CircleCheck, Info, TriangleAlert, WifiOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { Spinner } from './Spinner';

export type Tone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const CHIP: Record<Tone, string> = {
  neutral: 'bg-fill text-fg-secondary',
  accent: 'bg-accent-soft text-accent-text',
  success: 'bg-success-soft text-success',
  warning: 'bg-warning-soft text-warning',
  danger: 'bg-danger-soft text-danger',
  info: 'bg-info-soft text-info',
};

const DOT: Record<Tone, string> = {
  neutral: 'bg-fg-tertiary',
  accent: 'bg-accent-text',
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
};

/** Compact pill for statuses ("Success", "Time limit exceeded", "Viewer"). */
export function StatusChip({
  tone = 'neutral',
  dot = false,
  children,
  className,
}: {
  tone?: Tone;
  dot?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex h-5 items-center gap-1.5 whitespace-nowrap rounded-full px-2 text-xs font-medium',
        CHIP[tone],
        className,
      )}
    >
      {dot && <span className={cx('size-1.5 rounded-full', DOT[tone])} aria-hidden="true" />}
      {children}
    </span>
  );
}

const BANNER_ICON: Record<Exclude<Tone, 'accent' | 'neutral'>, ReactNode> = {
  success: <CircleCheck size={16} strokeWidth={1.5} />,
  warning: <TriangleAlert size={16} strokeWidth={1.5} />,
  danger: <CircleAlert size={16} strokeWidth={1.5} />,
  info: <Info size={16} strokeWidth={1.5} />,
};

/** Inline message for page or panel level states. */
export function Banner({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: 'success' | 'warning' | 'danger' | 'info';
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div
      role={tone === 'danger' || tone === 'warning' ? 'alert' : 'status'}
      className={cx('flex items-start gap-3 rounded-md px-3 py-2.5', CHIP[tone])}
    >
      <span className="mt-px shrink-0">{BANNER_ICON[tone]}</span>
      <div className="flex flex-1 flex-col gap-0.5">
        <p className="text-sm font-medium">{title}</p>
        {children && <div className="text-xs text-fg">{children}</div>}
      </div>
      {action && <div className="shrink-0 self-center">{action}</div>}
    </div>
  );
}

export type ConnectionState = 'connected' | 'connecting' | 'reconnecting' | 'offline';

const CONNECTION: Record<ConnectionState, { label: string; tone: Tone }> = {
  connected: { label: 'Live', tone: 'success' },
  connecting: { label: 'Connecting', tone: 'neutral' },
  reconnecting: { label: 'Reconnecting', tone: 'warning' },
  offline: { label: 'Offline', tone: 'danger' },
};

export function ConnectionPill({ state }: { state: ConnectionState }) {
  const { label, tone } = CONNECTION[state];
  return (
    <span
      role="status"
      aria-live="polite"
      className={cx(
        'inline-flex h-6 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium',
        CHIP[tone],
      )}
    >
      {state === 'connected' && (
        <span className="size-1.5 rounded-full bg-success" aria-hidden="true" />
      )}
      {(state === 'connecting' || state === 'reconnecting') && <Spinner size={11} />}
      {state === 'offline' && <WifiOff size={12} strokeWidth={1.75} aria-hidden="true" />}
      {label}
    </span>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cx('block animate-pulse rounded-xs bg-fill-strong', className)}
    />
  );
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="flex size-10 items-center justify-center rounded-md bg-fill text-fg-secondary">
        {icon}
      </span>
      <div className="flex max-w-80 flex-col gap-1">
        <p className="text-base font-semibold text-fg">{title}</p>
        {children && <p className="text-sm text-fg-secondary">{children}</p>}
      </div>
      {action && <div className="pt-1">{action}</div>}
    </div>
  );
}

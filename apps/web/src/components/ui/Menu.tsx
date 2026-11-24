import { DropdownMenu as M, Popover as P } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { Kbd } from './Kbd';

const content =
  'anim-pop z-50 min-w-48 rounded-md border border-separator bg-surface p-1 shadow-2 outline-none';

export function Menu({
  trigger,
  children,
  align = 'end',
}: {
  trigger: ReactNode;
  children: ReactNode;
  align?: 'start' | 'end' | 'center';
}) {
  return (
    <M.Root>
      <M.Trigger asChild>{trigger}</M.Trigger>
      <M.Portal>
        <M.Content align={align} sideOffset={6} className={content}>
          {children}
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}

export function MenuItem({
  icon,
  children,
  shortcut,
  onSelect,
  tone = 'default',
  disabled,
}: {
  icon?: ReactNode;
  children: ReactNode;
  shortcut?: string[];
  onSelect?: () => void;
  tone?: 'default' | 'danger';
  disabled?: boolean;
}) {
  return (
    <M.Item
      onSelect={onSelect}
      disabled={disabled}
      className={cx(
        'flex h-7 cursor-default select-none items-center gap-2 rounded-xs px-2 text-sm outline-none',
        'data-[disabled]:opacity-45',
        tone === 'danger'
          ? 'text-danger data-[highlighted]:bg-danger-fill data-[highlighted]:text-on-fill'
          : 'text-fg data-[highlighted]:bg-accent data-[highlighted]:text-on-fill',
      )}
    >
      {icon && <span className="flex w-4 justify-center opacity-80">{icon}</span>}
      <span className="flex-1">{children}</span>
      {shortcut && (
        <span className="flex gap-0.5">
          {shortcut.map((k) => (
            <Kbd key={k}>{k}</Kbd>
          ))}
        </span>
      )}
    </M.Item>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <M.Label className="px-2 pb-1 pt-1.5 text-2xs font-medium text-fg-secondary">
      {children}
    </M.Label>
  );
}

export function MenuSeparator() {
  return <M.Separator className="my-1 h-px bg-separator" />;
}

export function Popover({
  trigger,
  children,
  side = 'bottom',
  align = 'center',
  className,
}: {
  trigger: ReactNode;
  children: ReactNode;
  side?: 'top' | 'bottom' | 'left' | 'right';
  align?: 'start' | 'center' | 'end';
  className?: string;
}) {
  return (
    <P.Root>
      <P.Trigger asChild>{trigger}</P.Trigger>
      <P.Portal>
        <P.Content
          side={side}
          align={align}
          sideOffset={8}
          className={cx(content, 'p-3', className)}
        >
          {children}
        </P.Content>
      </P.Portal>
    </P.Root>
  );
}

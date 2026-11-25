import { Check, ChevronDown } from 'lucide-react';
import { Select as S } from 'radix-ui';
import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';

export type SelectOption<T extends string> = { value: T; label: ReactNode; icon?: ReactNode };

export function Select<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
  className,
  disabled,
}: {
  value: T;
  onChange: (value: T) => void;
  options: SelectOption<T>[];
  label: string;
  size?: 'sm' | 'md';
  className?: string;
  disabled?: boolean;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <S.Root
      value={value}
      onValueChange={(v: string) => {
        const next = options.find((o) => o.value === v);
        if (next) onChange(next.value);
      }}
      disabled={disabled}
    >
      <S.Trigger
        aria-label={label}
        className={cx(
          'inline-flex max-w-full min-w-0 items-center justify-between gap-2 rounded-sm border border-border-strong bg-surface text-fg',
          'hover:bg-surface-2 data-[state=open]:bg-surface-2 disabled:opacity-45',
          size === 'sm' ? 'h-7 pl-2 pr-1.5 text-xs' : 'h-8 pl-3 pr-2 text-sm',
          className,
        )}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {current?.icon}
          {/* Labels never wrap inside the trigger; long ones are cut with an ellipsis. */}
          <span className="truncate whitespace-nowrap">
            <S.Value>{current?.label}</S.Value>
          </span>
        </span>
        <S.Icon>
          <ChevronDown size={14} strokeWidth={1.5} className="text-fg-tertiary" />
        </S.Icon>
      </S.Trigger>
      <S.Portal>
        <S.Content
          position="popper"
          sideOffset={4}
          className="anim-pop z-50 min-w-(--radix-select-trigger-width) overflow-hidden rounded-md border border-separator bg-surface p-1 shadow-2"
        >
          <S.Viewport>
            {options.map((o) => (
              <S.Item
                key={o.value}
                value={o.value}
                className="relative flex h-7 cursor-default select-none items-center gap-2 rounded-xs pl-2 pr-8 text-sm text-fg outline-none data-[highlighted]:bg-accent data-[highlighted]:text-on-fill"
              >
                {o.icon}
                <S.ItemText>{o.label}</S.ItemText>
                <S.ItemIndicator className="absolute right-2">
                  <Check size={14} strokeWidth={1.75} />
                </S.ItemIndicator>
              </S.Item>
            ))}
          </S.Viewport>
        </S.Content>
      </S.Portal>
    </S.Root>
  );
}

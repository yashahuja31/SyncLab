import { motion } from 'motion/react';
import { Tabs as T } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { motion as tokens } from '../../design/tokens';
import { cx } from '../../lib/cx';

export type TabItem<T extends string> = {
  value: T;
  label: ReactNode;
  content: ReactNode;
  keepMounted?: true;
};

/** Underline tabs with a sliding indicator. */
export function Tabs<T extends string>({
  value,
  onChange,
  items,
  label,
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  items: TabItem<T>[];
  label: string;
  className?: string;
}) {
  const layoutId = useId();
  return (
    <T.Root
      value={value}
      onValueChange={(v: string) => {
        const next = items.find((i) => i.value === v);
        if (next) onChange(next.value);
      }}
      className={cx('flex min-h-0 flex-col', className)}
    >
      <T.List aria-label={label} className="flex gap-4 border-b border-separator px-1">
        {items.map((i) => (
          <T.Trigger
            key={i.value}
            value={i.value}
            className="relative -mb-px flex h-9 items-center text-sm font-medium text-fg-secondary transition-colors duration-(--dur-fast) hover:text-fg data-[state=active]:text-fg"
          >
            {i.label}
            {i.value === value && (
              <motion.span
                layoutId={layoutId}
                transition={tokens.spring}
                className="absolute inset-x-0 bottom-0 h-0.5 rounded-full bg-fg"
              />
            )}
          </T.Trigger>
        ))}
      </T.List>
      {items.map((i) => (
        <T.Content
          key={i.value}
          value={i.value}
          forceMount={i.keepMounted}
          hidden={i.value !== value}
          className="min-h-0 flex-1 outline-none"
        >
          {i.content}
        </T.Content>
      ))}
    </T.Root>
  );
}

import { motion } from 'motion/react';
import { ToggleGroup } from 'radix-ui';
import { useId, type ReactNode } from 'react';
import { motion as tokens } from '../../design/tokens';
import { cx } from '../../lib/cx';

export type Segment<T extends string> = { value: T; label: ReactNode; ariaLabel?: string };

/** Single-choice control with a sliding thumb (shared layout animation). */
export function SegmentedControl<T extends string>({
  value,
  onChange,
  segments,
  label,
  size = 'md',
  className,
}: {
  value: T;
  onChange: (value: T) => void;
  segments: Segment<T>[];
  label: string;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const layoutId = useId();
  return (
    <ToggleGroup.Root
      type="single"
      value={value}
      onValueChange={(v: string) => {
        const next = segments.find((s) => s.value === v);
        if (next) onChange(next.value);
      }}
      aria-label={label}
      className={cx('inline-flex rounded-sm bg-fill p-0.5', className)}
    >
      {segments.map((s) => {
        const selected = s.value === value;
        return (
          <ToggleGroup.Item
            key={s.value}
            value={s.value}
            aria-label={s.ariaLabel}
            className={cx(
              'relative flex items-center justify-center gap-1.5 rounded-[8px] font-medium',
              'transition-colors duration-(--dur-fast) ease-standard',
              size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-3 text-sm',
              // Every label uses the primary text color (the grey track lowers contrast); the
              // selected one is marked by the raised pill behind it.
              'text-fg',
            )}
          >
            {selected && (
              <motion.span
                layoutId={layoutId}
                transition={tokens.spring}
                className="absolute inset-0 rounded-[8px] bg-surface shadow-1 dark:bg-surface-3"
              />
            )}
            <span className="relative z-10 flex items-center gap-1.5">{s.label}</span>
          </ToggleGroup.Item>
        );
      })}
    </ToggleGroup.Root>
  );
}

import type { KeyboardEvent, ReactNode } from 'react';
import { cx } from '../../lib/cx';

export type Tab<T extends string> = { value: T; label: ReactNode };

/**
 * A light tab list for the landing page (the app's Tabs component brings an animation library the
 * public pages do not need). Arrow keys, Home and End move between tabs, as WAI-ARIA describes.
 */
export function TabList<T extends string>({
  label,
  tabs,
  value,
  onChange,
  idPrefix,
  className,
}: {
  label: string;
  tabs: Tab<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Tabs get `${idPrefix}-tab-${value}`; the panel must be `${idPrefix}-panel`. */
  idPrefix: string;
  className?: string;
}) {
  const move = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((t) => t.value === value);
    const last = tabs.length - 1;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowDown'
        ? index === last
          ? 0
          : index + 1
        : e.key === 'ArrowLeft' || e.key === 'ArrowUp'
          ? index === 0
            ? last
            : index - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : null;
    const tab = next === null ? undefined : tabs[next];
    if (!tab) return;
    e.preventDefault();
    onChange(tab.value);
    document.getElementById(`${idPrefix}-tab-${tab.value}`)?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={move}
      className={cx('flex flex-wrap gap-1', className)}
    >
      {tabs.map((t) => {
        const selected = t.value === value;
        return (
          <button
            key={t.value}
            id={`${idPrefix}-tab-${t.value}`}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel`}
            tabIndex={selected ? 0 : -1}
            onClick={() => {
              onChange(t.value);
            }}
            className={cx(
              'h-8 rounded-sm px-3 text-sm font-medium outline-none transition-colors duration-(--dur-fast)',
              'focus-visible:ring-2 focus-visible:ring-accent-text',
              selected ? 'bg-fill-strong text-fg' : 'text-fg-secondary hover:bg-fill hover:text-fg',
            )}
          >
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

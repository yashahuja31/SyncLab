import type { ReactNode } from 'react';
import { cx } from '../../lib/cx';
import { useInView } from './in-view';

/** Content that rises into place the first time it scrolls into view. */
export function Reveal({
  children,
  className,
  delay = 0,
}: {
  children: ReactNode;
  className?: string;
  /** Milliseconds to wait after the element enters the view, for staggered groups. */
  delay?: number;
}) {
  const ref = useInView<HTMLDivElement>((el) => {
    el.dataset.visible = 'true';
  });
  return (
    <div
      ref={ref}
      className={cx('reveal', className)}
      style={{ transitionDelay: `${String(delay)}ms` }}
    >
      {children}
    </div>
  );
}

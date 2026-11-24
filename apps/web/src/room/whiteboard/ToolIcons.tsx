import type { ReactNode } from 'react';

/**
 * Custom whiteboard tool icons, drawn on the same 24 px grid and 1.5 px stroke as the Lucide set so
 * the toolbar reads as one family.
 */
function Icon({ children, size = 20 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export const SelectIcon = () => (
  <Icon>
    <path d="M6 4.5 18.5 11l-5.6 1.6L10.6 18Z" />
  </Icon>
);

export const HandIcon = () => (
  <Icon>
    <path d="M8.5 12V6.25a1.25 1.25 0 0 1 2.5 0V11m0-5.75a1.25 1.25 0 0 1 2.5 0V11m0-4.25a1.25 1.25 0 0 1 2.5 0V12m0-2.75a1.25 1.25 0 0 1 2.5 0V14a6 6 0 0 1-6 6h-.7a6 6 0 0 1-4.7-2.3L5 14.6a1.3 1.3 0 0 1 2-1.6L8.5 14.5" />
  </Icon>
);

export const RectIcon = () => (
  <Icon>
    <rect x="4.5" y="6" width="15" height="12" rx="2" />
  </Icon>
);

export const EllipseIcon = () => (
  <Icon>
    <ellipse cx="12" cy="12" rx="7.5" ry="6" />
  </Icon>
);

export const LineIcon = () => (
  <Icon>
    <path d="M5.5 18.5 18.5 5.5" />
  </Icon>
);

export const ArrowIcon = () => (
  <Icon>
    <path d="M5.5 18.5 18.5 5.5M11 5.5h7.5V13" />
  </Icon>
);

export const TextIcon = () => (
  <Icon>
    <path d="M6 7V5.5h12V7M12 5.5v13M9.5 18.5h5" />
  </Icon>
);

export const PenIcon = () => (
  <Icon>
    <path d="M4.5 17.5c2.5-1 3.5-6 6-6.5s2.2 3.5 4.5 3.2c1.7-.2 2.6-2.4 4.5-3.7" />
  </Icon>
);

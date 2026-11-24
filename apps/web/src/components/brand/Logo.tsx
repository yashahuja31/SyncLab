import { cx } from '../../lib/cx';

/*
 * The SyncLab brand from logos/D-braces-carets: a pair of curly braces holding two text carets,
 * one per collaborator (blue and orange). Paths are copied verbatim from the supplied SVGs; colors
 * come from the brand tokens so the mark follows light and dark themes.
 */

const BRACE =
  'M98 44 C74 44 72 62 72 80 V104 C72 118 66 126 50 128 C66 130 72 138 72 152 V176 C72 194 74 212 98 212';
const CARET_A = 'M107 68 H125 M107 156 H125 M116 68 V156';
const CARET_B = 'M131 100 H149 M131 188 H149 M140 100 V188';

/** Outlined wordmark glyphs from the lockup ("Sync" then "Lab"), in font units scaled by 0.02832. */
const SYNC = [
  [
    '0',
    'M673 -23C1029 -23 1237 156 1237 418C1237 678 1020 793 799 846L660 882C539 912 406 962 406 1087C406 1200 508 1283 676 1283C837 1283 945 1209 958 1082H1217C1210 1331 998 1510 680 1510C368 1510 136 1334 136 1071C136 861 283 735 532 671L701 627C862 585 970 536 970 420C970 292 847 205 671 205C503 205 370 281 358 438H95C107 144 326 -23 673 -23Z',
  ],
  [
    '37.03',
    'M127 -399C162 -413 227 -426 301 -426C503 -426 618 -323 686 -144L1166 1118H891L680 510C647 414 622 317 597 219C575 317 553 413 521 510L317 1118H39L461 -4L445 -75C418 -203 336 -235 219 -204L188 -196Z',
  ],
  [
    '70.46',
    'M398 655C398 817 498 911 637 911C773 911 855 821 855 671V0H1115V711C1115 980 963 1132 733 1132C569 1132 453 1052 387 895L384 1118H138V0H398Z',
  ],
  [
    '105.25',
    'M623 -23C874 -23 1060 113 1108 336L865 387C838 266 753 188 625 188C444 188 354 347 354 554C354 763 444 921 625 921C751 921 834 846 862 730L1105 781C1057 999 872 1132 623 1132C297 1132 89 901 89 553C89 209 297 -23 623 -23Z',
  ],
] as const;
const LAB = [
  ['138.34', 'M180 0H1060V168H370V1490H180Z'],
  [
    '170.44',
    'M471 -26C660 -26 765 73 803 152H815V0H992V737C992 1086 723 1132 573 1132C400 1132 208 1070 122 867L295 810C330 888 417 974 578 974C733 974 812 894 812 755V749C812 666 724 672 525 647C318 621 90 574 90 318C90 98 259 -26 471 -26ZM502 133C368 133 271 193 271 309C271 436 386 478 517 495C586 504 782 524 812 559V404C812 267 701 133 502 133Z',
  ],
  [
    '202.31',
    'M677 -24C956 -24 1150 200 1150 556C1150 910 955 1132 676 1132C458 1132 389 998 352 939H338V1490H158V0H332V173H352C389 111 464 -24 677 -24ZM650 137C447 137 336 309 336 558C336 805 444 971 650 971C862 971 967 790 967 558C967 323 859 137 650 137Z',
  ],
] as const;

const glyph = (x: string) => `translate(${x} 0) scale(0.02832 -0.02832)`;

/** The braces-and-carets mark. `tile` places it on the dark app-icon square used for the favicon. */
export function LogoMark({
  size = 24,
  className,
  tile = false,
}: {
  size?: number;
  className?: string;
  tile?: boolean;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox={tile ? '0 0 256 256' : '36 36 184 184'}
      fill="none"
      aria-hidden="true"
      className={cx('shrink-0', className)}
    >
      {tile && <rect width="256" height="256" rx="58" className="fill-brand-tile" />}
      <g
        strokeLinecap="round"
        strokeLinejoin="round"
        transform={tile ? 'translate(36 36) scale(.72)' : undefined}
      >
        <path
          d={BRACE}
          strokeWidth="18"
          className={tile ? 'stroke-brand-on-tile' : 'stroke-brand-ink'}
        />
        <path
          d={BRACE}
          strokeWidth="18"
          transform="translate(256 0) scale(-1 1)"
          className={tile ? 'stroke-brand-on-tile' : 'stroke-brand-ink'}
        />
        <path d={CARET_A} strokeWidth="12" className="stroke-brand-caret-a" />
        <path d={CARET_B} strokeWidth="12" className="stroke-brand-caret-b" />
      </g>
    </svg>
  );
}

/** "SyncLab" wordmark from the supplied lockup; `height` is the rendered cap-to-descender height. */
export function Wordmark({ height = 16, className }: { height?: number; className?: string }) {
  return (
    <svg
      height={height}
      width={Math.round((height * 236) / 57)}
      viewBox="0 -43.5 236 57"
      role="img"
      aria-label="SyncLab"
      className={cx('shrink-0', className)}
    >
      <g className="fill-fg">
        {SYNC.map(([x, d]) => (
          <path key={x} d={d} transform={glyph(x)} />
        ))}
      </g>
      <g className="fill-fg-secondary">
        {LAB.map(([x, d]) => (
          <path key={x} d={d} transform={glyph(x)} />
        ))}
      </g>
    </svg>
  );
}

/** Mark plus wordmark, sized by the mark. */
export function Logo({ className, size = 22 }: { className?: string; size?: number }) {
  return (
    <span className={cx('inline-flex items-center gap-1.5', className)}>
      <LogoMark size={size} />
      <Wordmark height={Math.round(size * 0.72)} />
    </span>
  );
}

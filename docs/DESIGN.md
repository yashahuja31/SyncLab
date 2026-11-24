# Design system

SyncLab aims for the restraint of Apple's own apps (Notes, Freeform, Xcode) and of refined developer tools like Linear: calm, precise and content-first. Quality comes from consistency and detail, not decoration. The code and the drawing are the content; chrome stays quiet around them.

The single source of truth for every value below is `apps/web/src/design/tokens.ts`. `npm run tokens -w @synclab/web` generates `apps/web/src/styles/tokens.css` from it. A unit test checks that the CSS is up to date and that every text/background pair meets WCAG AA. Components never use raw colors: Tailwind's default palette is disabled, so only token utilities exist.

## Principles

1. **Content first.** Editor, canvas and console fill the window. Toolbars are thin, translucent and float over content instead of boxing it in.
2. **One clear action.** Each surface has at most one filled (accent) button. Everything else is quiet: plain text, a subtle fill, or an icon.
3. **Hairlines over boxes.** Separate regions with 1 px separators and a shift in surface tone, not heavy borders or shadows.
4. **Calm motion.** Motion explains a change of state (a sheet arriving, a thumb sliding) and never decorates. It animates only `transform` and `opacity`, and respects `prefers-reduced-motion`.
5. **Specific words.** Copy says what happened and what to do next. No exclamation marks, emoji or filler.

## Anti-patterns (rejected in review)

Purple/blue gradient heroes and glowing blobs · emoji as icons or in copy · three-column icon-card feature grids · stock shadcn/Material look · the same large radius on everything · heavy drop shadows · bouncy decorative animation · "Welcome back 👋" copy · lorem ipsum or fake data · inconsistent spacing · centring everything · low-contrast grey on grey · mock screenshots (only real captures of the running app).

## Grid and spacing

4 px base unit. The spacing scale is **4 / 8 / 12 / 16 / 24 / 32 / 48 / 64** (Tailwind `1 2 3 4 6 8 12 16`). No other values.

| Use                         | Value                                 |
| --------------------------- | ------------------------------------- |
| Icon to label, inside chips | 4–8                                   |
| Control padding (x)         | 12 (small 8)                          |
| Between related controls    | 8                                     |
| Between groups in a toolbar | 16                                    |
| Card padding                | 16–24                                 |
| Section spacing on pages    | 48–64                                 |
| Page gutter                 | 16 (phone), 24 (tablet), 32 (desktop) |

Control heights: 28 (small), 32 (default), 40 (large and form inputs on auth pages).

## Radius by role

| Token          | px   | Used for                                                                    |
| -------------- | ---- | --------------------------------------------------------------------------- |
| `rounded-xs`   | 6    | checkboxes, kbd, menu items, tooltips, tags                                 |
| `rounded-sm`   | 10   | buttons, inputs, selects, segmented controls                                |
| `rounded-md`   | 14   | cards, popovers, menus, toasts, the console panel                           |
| `rounded-lg`   | 20   | dialogs, sheets                                                             |
| `rounded-full` | pill | avatars, status chips, the floating whiteboard toolbar, the connection pill |

Nested corners follow `inner = outer − padding` (a 10 px button inside a 14 px card with 4 px padding).

## Color

All pairs are checked in `tokens.test.ts`: body and secondary text ≥ 4.5:1 on every surface they appear on, white on accent and danger fills ≥ 4.5:1, presence colors ≥ 4.5:1 with white label text, and ≥ 3:1 against both canvases.

### Neutrals

| Token                  | Light             | Dark                    | Use                                           |
| ---------------------- | ----------------- | ----------------------- | --------------------------------------------- |
| `canvas`               | `#F5F5F7`         | `#101012`               | app background                                |
| `surface`              | `#FFFFFF`         | `#1C1C1E`               | cards, panels, editor                         |
| `surface-2`            | `#FAFAFC`         | `#2C2C2E`               | secondary panels, inputs                      |
| `surface-3`            | `#F0F0F3`         | `#3A3A3C`               | pressed or selected rows                      |
| `fg`                   | `#1D1D1F`         | `#F5F5F7`               | primary text                                  |
| `fg-secondary`         | `#6E6E73`         | `#A1A1A6`               | secondary text, labels                        |
| `fg-tertiary`          | `#8D8D92`         | `#7C7C80`               | icons, placeholders (non-essential text only) |
| `separator`            | `rgba(0,0,0,.08)` | `rgba(255,255,255,.10)` | hairlines                                     |
| `border-strong`        | `rgba(0,0,0,.14)` | `rgba(255,255,255,.16)` | input borders                                 |
| `fill` / `fill-strong` | 4 % / 7 % black   | 6 % / 10 % white        | hover and pressed backgrounds                 |

### Accent (six choices; Blue is the default)

Each accent defines a **fill** (buttons, selected states, carrying white text), a **text** variant (links and accent-colored labels, AA on the canvas, the surfaces and its own soft tint). The starting values from the brief (`#0071E3` / `#2997FF` for Blue) were adjusted by the contrast test, and a **soft** tint (selected backgrounds). The focus ring uses the text variant.

| Accent   | Fill (both) | Text light | Text dark |
| -------- | ----------- | ---------- | --------- |
| Blue     | `#0071E3`   | `#0065CA`  | `#54ACFF` |
| Purple   | `#7D3AC1`   | `#7D3AC1`  | `#C291FF` |
| Pink     | `#C2185B`   | `#B0174F`  | `#FF79AE` |
| Orange   | `#B35000`   | `#A34800`  | `#FF9F40` |
| Green    | `#1F7A3A`   | `#1A7334`  | `#4CD474` |
| Graphite | `#55555A`   | `#48484D`  | `#C7C7CC` |

### Semantic

| Token   | Light     | Dark      |
| ------- | --------- | --------- |
| success | `#1C7637` | `#4CD474` |
| warning | `#945700` | `#FFC048` |
| danger  | `#C4271F` | `#FF8079` |
| info    | `#0065CA` | `#5DABFF` |

Each has a `-soft` background (10 % light, 14 % dark) for status chips and banners. Text on a soft background uses the solid color and is checked for AA. Destructive buttons use `danger-fill` `#C4271F` with white text in both themes.

### Presence

Eight colors for collaborator avatars, cursors and selection flags. They are distinguishable from each other and carry white label text:

`#0A6FD1` blue · `#C2255C` rose · `#1B7D44` green · `#8B40CF` violet · `#B05300` orange · `#0B7A84` teal · `#5856D6` indigo · `#6B7800` olive

Selections use the same color at 25 % (light) / 35 % (dark) opacity.

## Typography

Stack: `-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter Variable", system-ui, sans-serif`. Mono: `"SF Mono", "JetBrains Mono Variable", ui-monospace, Menlo, Consolas, monospace`. Inter and JetBrains Mono are self-hosted (`@fontsource-variable`, `font-display: swap`). Apple devices use SF, and everyone else gets Inter.

| Token       | Size / line height | Tracking | Use                                       |
| ----------- | ------------------ | -------- | ----------------------------------------- |
| `text-2xs`  | 11 / 14            | +0.01em  | captions, kbd, timestamps                 |
| `text-xs`   | 12 / 16            | 0        | labels, chips, metadata                   |
| `text-sm`   | 13 / 18            | −0.003em | default UI text, menus, buttons           |
| `text-base` | 15 / 22            | −0.009em | body copy, form inputs on auth pages      |
| `text-lg`   | 17 / 24            | −0.014em | section titles, dialog titles             |
| `text-xl`   | 22 / 28            | −0.019em | page titles                               |
| `text-2xl`  | 28 / 34            | −0.021em | landing section headings                  |
| `text-3xl`  | 40 / 46            | −0.026em | landing headline (phones step down to 28) |

Weights: 400 regular, 500 medium (labels, buttons), 600 semibold (titles). No other weights. Durations, counts and timestamps use `tabular-nums`. Text is antialiased (`-webkit-font-smoothing: antialiased`).

## Surfaces and elevation

| Level | Use                                               | Treatment                                                                                                                                                                            |
| ----- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0     | canvas                                            | `canvas`                                                                                                                                                                             |
| 1     | panels, cards                                     | `surface` + hairline `separator` border, no shadow                                                                                                                                   |
| 2     | popovers, menus, toasts                           | `surface` + `shadow-2` + hairline                                                                                                                                                    |
| 3     | dialogs, sheets                                   | `surface` + `shadow-3` + hairline, scrim at 30 % (light) / 50 % (dark)                                                                                                               |
| Glass | top toolbar, floating whiteboard toolbar, sidebar | `glass` background + `backdrop-filter: blur(20px) saturate(180%)` + hairline + 1 px inner top highlight. An opaque `surface` fallback applies when `backdrop-filter` is unsupported. |

Shadows are soft, low-opacity and multi-layered (see tokens). Dark mode relies on hairlines more than shadows.

## Motion

| Token        | Value                               | Use                                                        |
| ------------ | ----------------------------------- | ---------------------------------------------------------- |
| `--dur-fast` | 150 ms                              | hover, press, color changes                                |
| `--dur`      | 250 ms                              | popovers, menus, tabs                                      |
| `--dur-slow` | 400 ms                              | dialogs, sheets, panel collapse                            |
| `--ease`     | `cubic-bezier(0.32, 0.72, 0, 1)`    | everything eased                                           |
| spring       | `stiffness 420, damping 38, mass 1` | segmented-control thumb, toolbar indicator (shared layout) |

Dialogs scale from 0.96 to 1 and fade in. Sheets slide 16 px. Popovers move 4 px toward their anchor. With `prefers-reduced-motion: reduce`, durations collapse to 0 and only opacity cross-fades remain (`MotionConfig reducedMotion="user"` plus a CSS override).

## Iconography

Lucide only, at a **1.5 px** stroke, sized 16 (inline, menus, buttons) and 20 (toolbars). Icons inherit `currentColor`. Whiteboard tool icons are custom SVGs drawn on the same 24 px grid with the same stroke. The SyncLab mark (supplied in `logos/D-braces-carets`, D26) is a pair of curly braces holding two text carets, blue and orange: two collaborators in one block of code. `Logo.tsx` renders the supplied paths with brand tokens, so it adapts to light and dark. The wordmark is the supplied outlined lockup ("Sync" in `fg`, "Lab" in `fg-secondary`). The favicon, app icons and Open Graph image are generated from it by `scripts/gen-icons.ts`.

## Themes

- Light, Dark and System, switchable instantly from the top bar and from Settings.
- Persisted in `localStorage` (`synclab:appearance`) and in the server profile (`/api/me/preferences`). The server value wins on sign-in.
- `public/theme-init.js` runs before first paint as an external file (the CSP forbids inline scripts). It sets `data-theme` and `data-accent` on `<html>`, so there is no flash of the wrong theme.
- Monaco (`synclab-light` / `synclab-dark`), the whiteboard canvas, scrollbars, `::selection`, the caret and the console all read the same tokens.

## Microcopy

- Buttons are verbs: "Create room", "Run", "Copy link". Never "Submit" or "OK".
- Errors say what happened and what to do: "That invite link was revoked. Ask the owner for a new one."
- Empty states have one sentence and one primary action.
- Sentence case everywhere. No exclamation marks.

## Accessibility

- WCAG 2.2 AA: contrast is checked in tests, and axe runs on every screen in Phase 9.
- Visible focus: a 2 px ring in the accent text color with a 2 px offset, shown on `:focus-visible` only.
- Full keyboard support. Radix provides dialog focus traps and focus return.
- Touch targets are at least 32 px on desktop and 40 px on touch layouts.
- Icon-only buttons always have an `aria-label` and a tooltip.

## Review loop

Each screen is captured with Playwright at 1440×900 and 390×844 in light and dark (`npm run screenshots:dev`, saved to `docs/screenshots/`), looked at, critiqued against this document and the anti-patterns, fixed and captured again before commit. Notes from each round are kept in `docs/screenshots/REVIEW.md`.

# Design review log

Screenshots are produced by `npm run screenshots:dev` (with the web dev server running) at 1440×900 and 390×844, in light and dark. Each round is looked at and checked against `docs/DESIGN.md` and its anti-pattern list before committing.

## Phase 3: component gallery and brand (2026-11-24)

### Round 1

| #   | Finding                                                                                                       | Fix                                                                                                                                                       |
| --- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | The logo's caret with a flag read as the letter "r" in brackets ("[r]") at icon sizes.                        | Redrew the mark as a tiny editor: two lines of code with an accent caret, inside the brackets (`favicon.svg`, `Logo.tsx`), and regenerated the PNG icons. |
| 2   | The Open Graph image rendered in Arial: Chromium blocked the `file://` font from a `setContent` page.         | `scripts/gen-icons.ts` embeds Inter as a data URL.                                                                                                        |
| 3   | In dark mode the logo tile (`fill: var(--fg)`) became a bright white square, the loudest element on the page. | The tile uses `fg` in light and `surface-3` in dark, with the strokes inverted.                                                                           |
| 4   | The loading button ("Running") looked disabled because `disabled` applied 45 % opacity.                       | A loading button keeps full color and uses `aria-busy` / `aria-disabled` plus `pointer-events: none`.                                                     |
| 5   | The skeleton card stretched to the empty-state card's height, leaving a large blank area.                     | The grid uses `items-start`.                                                                                                                              |
| 6   | On phones the type specimens were truncated with an ellipsis, hiding the sample.                              | Truncation applies only from `sm` up; phones wrap.                                                                                                        |
| 7   | Placeholder home: the logo was centred but the sentence left-aligned.                                         | The sentence is centred, with a max width.                                                                                                                |

Checked and kept: hairlines rather than boxes, a single accent fill per group, radius by role (10 px controls, 14 px cards, 20 px dialogs, pills for chips), no gradients or emoji, AA contrast (enforced by `tokens.test.ts`), and a quiet glass header.

### Round 2

All seven fixes confirmed in the recaptured images. The capture reported no console errors.

## Phase 4: app shell and screens (2026-11-24)

Captured with `npm run screenshots` (signed in as the seeded demo users): landing, sign-in, sign-up, 404, dashboard, command palette, new room dialog, settings, settings/account, shortcut sheet, invite join, no access. Each at desktop and phone sizes, light and dark (48 images). No console errors.

### Round 1

| #   | Finding                                                                                                                                                      | Fix                                                                                           |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| 1   | Dashboard and Settings content was centred in the area beside the sidebar, leaving a wide dead gutter and making the page feel detached from its navigation. | Content is left-aligned next to the sidebar, with a max width (the macOS split-view pattern). |
| 2   | In dark mode the sidebar used `surface-2` (#2C2C2E), a heavy grey slab next to the near-black canvas.                                                        | The sidebar uses `surface-2` in light and `surface` in dark.                                  |
| 3   | The door icon on "Join" read as a column at 16 px.                                                                                                           | Changed to the link icon (you join with a link).                                              |
| 4   | The room letter tile in the command palette disappeared on the highlighted row (grey on accent).                                                             | The tile switches to a translucent white tile with white text on the active row.              |
| 5   | On phones the dashboard toolbar squeezed the search field between two buttons.                                                                               | Search takes its own full-width row on phones.                                                |
| 6   | The join page said "Ada Lovelace invited you", but the app cannot know who shared the link.                                                                  | It now reads "Owned by Ada Lovelace · 2 members".                                             |
| 7   | The copy-invite toast said people "join as editors", which depends on `DEFAULT_JOIN_ROLE`.                                                                   | Neutral copy: "Anyone signed in who opens it can join this room."                             |
| 8   | The sign-in side panel wrapped every line after a few words.                                                                                                 | Widened to `max-w-md`.                                                                        |

### Round 2

All eight fixes confirmed in the recaptured images.

Known and accepted for now: the landing hero shows the dashboard because the collaborative workspace does not exist until Phases 5–7. It will be recaptured from the workspace then. Two rooms named "Test room" and "Test" in the development database came from manual API testing and appear in these captures; final report figures will be captured from a clean seeded database (Phase 9).

## Phases 5 and 6: workspace and whiteboard (2026-11-24)

Captured with `SCREENSHOT_BASE_URL=http://localhost:8088 npm run screenshots` against the Docker stack: everything above plus the workspace (editor and whiteboard side by side), the same room as a viewer, and the members dialog, at desktop and phone sizes in light and dark (60 images). The landing hero is now taken from the workspace. No console errors.

### Round 1

| #   | Finding                                                                                                                                      | Fix                                                                                                                                                           |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Your own avatar in the room toolbar read "A(": the initials included the "(you)" suffix.                                                     | Initials skip words that do not start with a letter or digit; the suffix stays in the tooltip and accessible name.                                            |
| 2   | The sketch's title sat above the board's opening view, so nobody saw it without panning.                                                     | A board whose drawing is outside the default view opens scrolled (and if needed zoomed out) to show it, unless you have already panned or zoomed.             |
| 3   | The "light" captures of signed-in screens were dark: the stored profile theme wins over the browser at sign-in.                              | The capture script sets the demo users' stored theme for each pass and restores it afterwards.                                                                |
| 4   | The demo room showed Python code with the language set to C++, and one cell label had been nudged by hand, so the figure looked broken.      | The capture script puts the seeded demo room back to its seeded language and shapes through the sync protocol before capturing (other content is left alone). |
| 5   | Capturing first failed with a 502 on every page, then the room never loaded its document. Both were real bugs (D31, D30), not design issues. | Fixed in the compose file and the sync server.                                                                                                                |

### Round 2

All fixes confirmed in the recaptured images. Viewer mode shows the banner, a disabled language picker and only the select and pan tools; the members dialog lists roles with the owner badge.

## Phase 7: console (2026-11-25)

The capture script now runs real code in the demo room before capturing (a time-limit case, then the room's program), and adds `console-history` (the time-limit run picked from the history). 64 images, no console errors.

| #   | Finding                                                                               | Fix                                                                               |
| --- | ------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| 1   | The program printed `->`, but the console showed an arrow: the code font's ligatures. | Ligatures are off in console output and stdin.                                    |
| 2   | On phones the run-history select wrapped its label over three lines and overflowed.   | Select labels never wrap (ellipsis); the console header wraps onto a second line. |
| 3   | On phones the room title shrank to "D…" once Run joined the toolbar.                  | Download moves to the command palette on phones.                                  |
| 4   | Two primary buttons (Run and Share) competed in the toolbar.                          | Share is a secondary button; Run is the one primary action.                       |

### Round 2

All fixes confirmed in the recaptured images.

## Phase 9: final capture (2026-11-25)

Recaptured with `npm run screenshots` after project folders, ten languages and the accessibility fixes; the capture reported no console errors. The workspace now shows the project's file panel beside the editor. Reviewed the workspace at desktop (light and dark) and phone sizes: the file panel, the open-file path, the console with a real run and the whiteboard render as intended, with no overlaps or clipped labels. The colour changes from the accessibility review (readable text in the secondary grey, segmented-control labels in the primary text colour, darker editor line numbers) are visible and consistent across both themes.

## Interactive landing page (2026-11-26)

Captured the landing page at desktop and phone sizes in light and dark (full page, reduced motion so every section is visible), plus a pass without reduced motion that scrolls through to check the reveal animations; no console errors. The original hero, steps and safety table are unchanged. The new sections follow the design rules: real content only (starter programs from `packages/shared`, captures of the running app, the measured benchmark), hairline section dividers alternating canvas and surface, one accent per group, no gradients, icon cards or emoji, and motion limited to opacity and transform. On phones the language and tour tabs wrap, the explorer stacks, and the figures go two per row. axe reports no violations on the page with every section revealed and an answer open, in both themes. The hero screenshot is the largest paint, so it is shown without an entrance animation.

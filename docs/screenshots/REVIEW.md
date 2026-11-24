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

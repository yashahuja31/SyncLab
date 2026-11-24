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

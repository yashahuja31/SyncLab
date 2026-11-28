# Progress

SyncLab 1.0.0 is released and all planned phases are complete. This file is the historical phase log. For current setup instructions, start with the [README](../README.md); for dated verification results, see [Testing](TESTING.md). Each phase records the checks and implementation status at that point in time.

## Status

| Phase | Title                 | State |
| ----- | --------------------- | ----- |
| 0     | Foundation            | done  |
| 1     | Accounts and rooms    | done  |
| 2     | Sync server           | done  |
| 3     | Design foundations    | done  |
| 4     | App shell and screens | done  |
| 5     | Editor workspace      | done  |
| 6     | Whiteboard            | done  |
| 7     | Execution engine      | done  |
| 8     | Hardening             | done  |
| 9     | Verification          | done  |
| 10    | Release               | done  |

## Phase 0: Foundation (done)

- npm workspaces monorepo: `apps/server`, `apps/worker`, `apps/web`, `packages/shared`.
- Tooling: TypeScript 6 strict, ESLint 10 flat config with type-aware `strictTypeChecked`, Prettier, Husky + lint-staged, Vitest 5 projects, `.nvmrc`, `.editorconfig`, `.gitattributes`.
- Server: zod-validated env config, Fastify app factory, `/health` and `/ready`, request ids, graceful shutdown, Prisma 7 schema for the full data model.
- Worker: validated config, Redis connection, graceful shutdown (the queue consumer arrived in Phase 7).
- Docker: multi-stage Dockerfiles for server, worker and web; compose with Caddy (TLS + WS), nginx web, server, one-shot migrate, worker, docker-socket-proxy, Postgres and Redis; dev override publishing DB/Redis on localhost.
- CI workflow, Dependabot.

Verified:

- `npm run typecheck`, `npm run lint`, `npm test` (8 tests) pass.
- `docker compose up -d --build` from `.env.example`: `/health` and `/ready` OK through Caddy and the SPA served with the CSP header (originally over HTTPS on 8443; switched to plain HTTP on http://localhost:8088 per D16 and re-verified, including a demo login).

## Phase 1: Accounts and rooms (done)

- Shared zod contracts (auth, users, rooms, preferences), role rules, NIST-style password policy, starter templates.
- Auth: argon2id, 15 min HS256 access JWT, rotating refresh tokens (hashed, family reuse detection, 10 s concurrent-tab grace), httpOnly SameSite=Strict refresh cookie scoped to /api/auth, double-submit CSRF on refresh/logout, per-IP auth rate limit, account lockout after repeated failures, constant-work login for unknown users.
- Profile, preferences, password change (revokes sessions), account deletion with owned-room transfer or deletion.
- Rooms: create (starter Yjs snapshot), list, read, rename, delete, invite preview/join, leave, members list/role change/remove, invite regenerate/revoke, member and room limits.
- Control bus (Redis pub/sub) publishing member-updated / member-removed / member-joined / room-renamed / room-deleted for the sync server (Phase 2).
- OpenAPI via fastify-type-provider-zod, Swagger UI at /docs. Helmet, CORS allow-list, Redis-backed global rate limit, uniform error shape.
- Initial Prisma migration; idempotent seed (demo users ada/grace/alan, password `synclab-demo-2026` unless SEED_DEMO_PASSWORD is set, and a demo room).

Verified: typecheck and lint clean; `npm test` 57 tests pass (shared, server unit, server integration against real Postgres + Redis); coverage 85.1 % lines / 75.2 % branches; seed run twice (second run reports data already present).

## Phase 2: Sync server (done)

- `POST /api/rooms/:id/ws-ticket`: single-use tickets in Redis (30 s TTL, bound to user, room and role).
- Own WebSocket server on `ws` + y-protocols for `/ws/:roomId` (Yjs sync + awareness) and `/events/:roomId` (JSON room events).
- Close codes: 4401 bad ticket, 4403 forbidden or removed, 4404 room deleted, 4413 oversize message, 4429 too many connections or messages, 4503 shutdown.
- Server-side viewer enforcement; live role changes; immediate disconnect on removal and room deletion; presence identity stamping; shape limit.
- Postgres persistence: buffered merged update rows, compaction (every N updates, on idle, on eviction, on shutdown), idle eviction, load on first connect.
- Heartbeat, per-connection rate limit, per-user connection limit, graceful shutdown.

Verified: lint and typecheck clean; `npm test` 74 tests pass, including 17 sync integration tests that use real `y-websocket` clients and raw sockets (ticket rejection and expiry, room binding, connection limit, two-client convergence, late joiner, shape cap, oversize close, identity stamping, viewer drops from both the client and hand-crafted frames, live demotion and promotion, removal closes with 4403, deletion closes with 4404, restart persistence, compaction and eviction). Coverage 85.8 % lines. Smoke-tested through Caddy in Docker: the events channel returns `hello`, and a bogus ticket closes with 4401.

Note: in the first run of the sync suite one test hit a 30 s hook timeout. It did not reproduce in three further full runs. Watch for it in CI.

## Tooling added between phases

- `postman/`: 37-request collection with assertions, run by `npm run test:api` (Newman via `npx`). Not yet executed: running `npx newman` needs the user's approval in Claude Code.
- `.claude/agents/` (`api-tester`, `test-runner`, `test-writer`) and the `/phase-check` command that orchestrates them after each phase.

## Phase 3: Design foundations (done)

Delivered:

- `docs/DESIGN.md`: principles, anti-patterns, spacing, radius by role, color, type, elevation, motion, icons, themes, microcopy, accessibility, review loop.
- `apps/web/src/design/tokens.ts` is the single source of truth. `npm run tokens -w @synclab/web` generates `src/styles/tokens.css`. `tokens.test.ts` checks that the CSS is up to date and checks WCAG AA for every text/background pair; the brief's starting colors were adjusted where they failed.
- Tailwind v4 with the default palette disabled (token utilities only). Base styles: focus ring, selection, scrollbars, glass surface, dot grid, reduced motion, Radix presentation animations.
- Themes: `public/theme-init.js` (pre-paint, CSP-safe) and a zustand appearance store (light/dark/system, six accents, OS change listener).
- Logo mark and wordmark (inline SVG).
- Components: Button, IconButton, Field/Input/PasswordInput/Textarea, SegmentedControl (sliding thumb), Switch, Select, Tabs, Dialog, ConfirmDialog, Menu, Popover, Tooltip, Toast, Avatar/AvatarStack, StatusChip, Banner, ConnectionPill, Skeleton, EmptyState, Kbd, Spinner, theme and accent controls.
- `/dev/components` gallery and a temporary home page.
- Web unit tests (`lib.test.ts`, `tokens.test.ts`).

- Favicon (SVG + PNG), app icons, web manifest and Open Graph image, generated by `npm run icons` (`scripts/gen-icons.ts`).
- `npm run screenshots:dev` (`scripts/capture-dev-screenshots.ts`). The review loop ran two rounds and found 7 issues, all fixed; notes are in `docs/screenshots/REVIEW.md` and final captures in `docs/screenshots/`.

Last verified (review on 2026-11-24): typecheck, lint and format clean; `npm test` 104 tests pass (10 files); coverage 85.8 % lines on server + shared; the web production build succeeds.

## Phase 3 follow-up

`/phase-check` added 9 web test files and found two bugs, both fixed in `622e5f3`: `Field` set `aria-describedby` to a hint that was not rendered when an error replaced it, and a loading `Button` still fired from the keyboard.

## Phase 4: App shell and screens (done)

- API layer: `api()` client with a typed `ApiError`; the access token is kept in memory and renewed 60 s before expiry; a single shared refresh request; session bootstrap from the refresh cookie; sign-out with a reason. TanStack Query hooks cover rooms, members, invites, preferences and profile.
- Routing (React Router 8, lazy routes): `/` landing, `/login`, `/register`, `/rooms`, `/rooms/:id` (stand-in until Phase 5), `/join/:code`, `/settings`, `/dev/components`, plus a 404 and a route error boundary. Guards redirect to sign-in with `next`, and `safeNext` blocks open redirects.
- Screens:
  - landing (headline, real dashboard screenshot swapping with the theme, How it works, Safe by design);
  - split sign-in and sign-up with inline zod validation, server field errors and autofill attributes;
  - dashboard: sidebar with recent rooms, room cards (role, members, last activity), search, card menu (copy invite, rename, delete, leave), skeleton, empty, no-results and error states;
  - create and join dialogs, and an invite join page;
  - settings: appearance, editor preferences, profile with cursor color, password, account deletion with an owned-room choice, shortcuts;
  - command palette (Ctrl/⌘K), shortcut sheet (?), Ctrl/⌘, for settings;
  - offline banner;
  - system pages: not found, error, no access, room deleted, removed, invalid invite, session ended.
- Appearance is synced to the server profile (the server value wins on sign-in).
- Seed: four demo rooms with runnable sample programs in all three languages (idempotent).
- Server: session refresh has its own rate limit (D22), with an integration test.
- `npm run screenshots` (`scripts/capture-screenshots.ts`): 12 screens × 2 sizes × 2 themes, failing on console errors. It also writes the landing hero images. The design review ran two rounds and found 8 issues, all fixed (`docs/screenshots/REVIEW.md`).

## Between phases 4 and 5: brand and Clerk

- The supplied logo (`logos/D-braces-carets`) is integrated everywhere (D26).
- Optional Clerk sign-in, enabled by its keys (D25), with 10 integration tests using a fake Clerk gateway.
- A session refresh that fails offline or on 429/5xx no longer signs the user out.

## Phase 5: Editor workspace (done; visual review completed in Phase 9)

- `RoomConnection`: owns the Y.Doc, the y-websocket provider (its built-in reconnect is disabled) and the events socket. Every (re)connect fetches a fresh single-use ticket. Exponential backoff runs 0.5 s → 15 s. Close codes: 4403 means removed, 4404 means room deleted, a ticket 403 or 404 maps to removed, forbidden or deleted. Online and offline events are followed, and "Retry now" skips the backoff. Live role changes and removal for the current user arrive from room events. Edits made while disconnected stay in the doc and sync on reconnect.
- Monaco (lazy chunk; workers bundled by Vite, no CDN) bound to `Y.Text` with y-monaco:
  - `synclab-light`/`synclab-dark` themes built from tokens and a new syntax palette;
  - remote cursors and selections in presence colors with name flags (CSS-escaped names);
  - per-user font size, word wrap, minimap and tab size;
  - read-only for viewers, with Monaco's own message.
- Workspace toolbar:
  - inline rename for the owner;
  - role chip, live presence avatars, connection pill;
  - Code / Split / Board layout switch;
  - shared language picker (`meta.language`, disabled for viewers);
  - download code, Members, Share (owner), theme toggle.
- Viewer banner and a reconnecting/offline banner. Resizable editor and whiteboard panes (`react-resizable-panels` v4) whose sizes are remembered; tabs on phones.
- Members dialog: online dots; owner changes roles and removes members with confirmation. Invite dialog: copy, new link, turn invites off.
- Vite alias for monaco-editor 0.57 deep imports used by y-monaco. Clerk code is lazy-loaded, so builds without Clerk do not ship it (main chunk 224 → 200 kB gzipped).
- Tests: 14 new (room connection lifecycle with fake sockets, cursor CSS, shared language).

The visual review was completed together with Phase 6 and the final capture was reviewed in Phase 9; see [the screenshot review log](screenshots/REVIEW.md).

## Phase 6: Whiteboard (done; visual review completed in Phase 9)

- Shared shape schema (`packages/shared/src/shapes.ts`): rect, ellipse, line/arrow, text and path; palette colors; validated on read; unknown types ignored (D27, D28).
- Canvas whiteboard:
  - tools: select (click, shift-click, marquee), move, resize handles, pan (hand, space or middle button), rectangle, ellipse, line, arrow, text (inline editor, double-click to edit), pen;
  - styling: color, outline or fill, stroke width;
  - editing: duplicate, delete, bring to front, send to back, per-user undo/redo (`Y.UndoManager` with a local origin), arrow-key nudge, select all;
  - view: zoom anchored at the pointer (Ctrl/⌘ + wheel or the zoom controls), fit drawing, remote pointers with names, device-pixel-ratio rendering;
  - output: PNG export (2×) and SVG export.
- Viewers can pan, zoom, select and export; editing tools are hidden and the server drops their writes.
- Custom tool icons on the Lucide grid. A theme-aware board palette in the tokens.
- Seed: the demo binary-search room includes a sketch of the first search step.
- Tests: 13 whiteboard tests (geometry, hit testing, undo isolation, invalid shapes ignored, SVG escaping, theme palette), 3 shape-schema tests, 1 seed-sketch test.

## Review after phase 6 (2026-11-24)

Validation: typecheck, lint and format are clean in every workspace; production builds of shared, server, worker and web succeed; the full test suite passes (counted in the commit message). Fixes from the code review:

- Whiteboard: committing a text edit by clicking the canvas could also commit it from the textarea's blur, duplicating the text. Each edit now finishes exactly once, and Escape can no longer be turned into a commit by the blur.
- Whiteboard: pen strokes stop growing at the schema's point limit (longer strokes would have been rejected on read and vanished); text input respects the 2,000-character limit; editing existing text keeps its own color.
- Server: `RedisControlBus.whenReady`, and the server listens only after it is subscribed (D29). This race was found by the new control bus integration test (3 tests).

Audit before phase 7 (2026-11-24):

- Server: messages that arrived while an idle room was loading from Postgres were dropped, so the first person into that room never received the document (D30). Found while capturing screenshots; covered by a regression test.
- Docker: the web container returned 502 for every page because nginx could not write its rendered config (D31).
- Web: avatar initials for yourself showed "A(" from the "(you)" suffix; initials now skip words that do not start with a letter or digit.
- Whiteboard: a board whose drawing lies outside the default view now opens showing it (the seeded title was off-screen).
- Removed the unused `EventsHub.roomCount`; the component gallery route exists only in development builds.
- `scripts/capture-screenshots.ts` now captures the workspace (editor, whiteboard, viewer mode, members dialog). The landing hero is taken from the workspace. The script prepares the seeded demo room through the sync protocol and sets the demo users' stored theme for each pass, restoring it afterwards.

Still to do before phases 5 and 6 count as fully verified:

- `/phase-check` for phases 5 and 6. The Postman run needs the Docker server image rebuilt for the `clerk_identity` migration.
- E2E (Playwright, two browsers) for co-editing and drawing: Phase 9.

## Phase 7: Execution engine (done)

- Shared contract (`packages/shared/src/schemas/execution.ts`): request, job data, outcome and run schemas, statuses and labels, the `execution` room event.
- API (`apps/server/src/modules/executions`): `POST /api/rooms/:id/execute` (editors and owners, 202), `GET /api/rooms/:id/executions`, `GET /api/executions/:jobId`. Size limits, one unfinished run per user (409), a per-room queue limit (429) admitted atomically in Redis, a per-user rate limit, BullMQ queue `execution` with retention, and `queued`/`running`/final events pushed to every member (D34).
- Worker (`apps/worker`): BullMQ consumer with `lockDuration` above the longest job and stalled jobs failed rather than retried (D35), the orphan reaper, and graceful shutdown that lets running jobs finish.
- Sandbox: a fresh container per step with every required restriction, source and stdin delivered as a tar archive on stdin to an in-image runner (D32), C++ compiled in a separate container with its own limits (D33), outcome classification (D36). Runtime images in `runtimes/`, built by Compose (D37) or `npm run runtimes:build`.
- Console: Run button and Cmd/Ctrl+Enter, output with status, who ran it and the duration, stdin, run history, live for every member; a Console tab on phones.
- Tests: worker unit tests (tar, stream demuxing, output caps, container options, outcome rules, executor with a fake sandbox), 6 real-container tests (`npm run test:sandbox`), 5 API integration tests against real BullMQ (queue to worker, push to every member, history, limits, crashed runner), web tests (console, history merging, event listener, Run flow), and 6 Postman requests that run a real program through the Docker stack.
- Found by the real-Docker tests and fixed: dockerode sent attach options as a request body that Docker sometimes read as stdin (corrupting about one archive in six); half-closing a combined attach connection cut off the output on Docker Desktop; a deadline promise would have crashed the worker after each run.

Also fixed during the phase:

- Whiteboard: with the Text tool, the click that opened the text box let the browser move focus to the board, so the box closed and typed letters switched tools (reported by the user). Undo never enabled in the development build: StrictMode's second effect run destroyed the memoised undo manager. Zoom controls overlapped the tool palette on narrow boards. Each has a regression test that fails on the old code; the first two were also checked in a real browser.
- Workspace: only the layout that fits the screen is mounted (the hidden phone layout used to create a second editor and whiteboard); console output has no ligatures (`->` was drawn as an arrow); the console switches to Output when a run arrives; selects never wrap their label.
- `npm test` excludes the sandbox project by configuration, because a `--project` filter made coverage report 0%.

Verified: typecheck, lint and format clean; 541/541 tests (52 files), coverage 87.8% statements (server 91.9%); `npm run test:sandbox` 6/6 with no containers left; Postman 99/99 assertions across 50 requests against the rebuilt Docker stack, including a Python program run through the socket proxy; screenshots recaptured (workspace with console, console history with a time-limit run).

## Between phases 7 and 8: tab titles, project folders, ten languages (2026-11-25)

Requested by the user after Phase 7.

- Tab titles: every page sets its own title (`useDocumentTitle`), so the tab no longer keeps the landing title after sign-in or a room name after leaving it.
- Project folders (D38): a room is a project with a shared tree of files and folders (create, rename, move by drag and drop, delete, upload files or a folder, download as ZIP, who-is-in-which-file dots). Run sends the whole project, so imports and includes between files work. Older rooms get the tree when the server loads them.
- Ten languages (D39): Python, JavaScript, TypeScript, Java, C++, C, C#, Go, Rust and PHP on eight runtime images (tag 1.1.0). In a one-file room, switching language keeps each language's code in the room and loads the template the first time.
- Found by the new tests and fixed: the worker failed on some long paths the API accepted (path limit now 180); the file panel could create paths a run could not send; file text and drafts without a file were not bounded by the file cap; a run that finished before its "running" notice was handled had its result pushed twice (this made an integration test flaky).
- Verified: typecheck, lint and format clean; 665/665 tests in 63 files for this commit (671/671 with the uncommitted Phase 8 work), coverage 90.8% lines, 79.3% branches; `npm run test:sandbox` 30/31 after the language change: the Python memory bomb ended at the 3 s time limit before reaching the memory limit, then passed 3/3 run alone (it is sensitive to machine load; an earlier run under memory pressure failed it the same way and also hung once in the C++ project test, which passed on rerun). Every language test passed (starter templates, compile errors, multi-file projects); Postman 111/111 assertions across 56 requests against the rebuilt stack.

## Phase 8: Hardening (done)

- Sandbox under attack: `sandbox.dtest.ts` runs hostile programs in real containers (memory bombs in Python and C++, fork bombs, network access, writes to the root filesystem, privilege checks, huge output, a compile bomb, reading past the input) and checks after every test that no sandbox container is left. The memory-bomb tests use the production time limit so a busy machine cannot make them end at the time limit first.
- Security review: `docs/SECURITY.md` has the threat model, every sandbox control, the hostile-program results, the OWASP Top 10 (2021) mapping, CSRF, WebSocket and secrets handling, and the scan results.
- Scans (2026-11-25): `npm audit --audit-level=high` 0 vulnerabilities; Trivy HIGH/CRITICAL (fixable) clean on all 11 images (server, worker, web and 8 runtimes) after slimming the C# image (D40). CI builds and scans every runtime image and runs the sandbox tests.
- Metrics: Prometheus `GET /metrics` on the server (requests and latency by route pattern, WebSocket connections, loaded rooms, queued and refused runs, outcomes, process metrics; not routed by Caddy, not in the OpenAPI document) and on the worker (`METRICS_PORT`, runs by language and outcome, run time, failures, active jobs, reaped containers).
- Images: Alpine packages upgraded at build time; npm, npx, corepack and yarn removed where only `node` runs (D40).
- Graceful shutdown: the worker gets a 70 s stop grace period. Checked against the running stack: stopping the worker during a 6 s Python run waited for it (7.4 s), the run ended `success` with all its output, and no sandbox container was left.
- Fixed: a run that finished before its "running" notice was handled had its result pushed twice (it made an integration test flaky; committed with the feature work).

Verified: typecheck, lint and format clean; 671/671 tests in 65 files, coverage 89.5% statements, 90.8% lines, 79.5% branches; `npm run test:sandbox` 31/31; Postman 111/111 assertions across 56 requests against the stack rebuilt from this tree.

## Phase 9: Verification (done)

- End to end (Playwright, `npm run test:e2e`, against the Docker stack): two people in one room in real browsers: creating a room, joining with an invite link, live co-editing, a new project file reaching the other person, a sandboxed run that imports it with the output shown to both, a drawing appearing on the other whiteboard, a role change to viewer that stops all writes, language switching in a one-file room, and the theme. The suite signs up its own users once per run and deletes them with their rooms.
- Accessibility: axe (WCAG 2.0/2.1 A and AA) on the landing, sign-in, sign-up, not-found, rooms, settings and room screens in light and dark. The first run failed on low-contrast text (tertiary grey for readable text, segmented-control labels, editor line numbers) and on the account menu's accessible name; all fixed, and the screens now report no violations of any impact.
- Visual snapshots of the signed-out screens in both themes (`e2e/__screenshots__`).
- WebSocket benchmark (`npm run bench:ws`, `bench/results.json`): 32 clients in one room, 500 edits: edit latency p50 7.3 ms, p95 17.4 ms, p99 43.4 ms; join p50 101 ms; 15,500 of 15,500 deliveries.
- Lighthouse (`npm run lighthouse`, `bench/lighthouse.json`): accessibility, best practices and SEO 100 on the public pages; performance 98 (desktop) and 78 (mobile) for the landing page in the recorded run, varying between runs on this machine. Fixed while measuring: the theme toggle pulled the segmented control and its animation library into every page; zod's code-generation probe tripped the CSP (now jitless, set in `theme-init.js` before any module loads); no `robots.txt`; React Router's missing first-load fallback.
- Frontend exposure review (`docs/SECURITY.md`, "What the browser can see"): the production build shipped 128 source maps that published the full source, and Swagger UI was public at `/docs`. Source maps are off; the API docs are off in production unless `API_DOCS=true`.
- `docs/TESTING.md` describes every suite and the latest results. Final screenshots recaptured (`docs/screenshots/REVIEW.md`).

Verified: typecheck, lint and format clean; 684/684 tests in 66 files, coverage 89.4% statements, 90.7% lines, 79.3% branches; `npm run test:e2e` 19/19 against the rebuilt stack; Postman 111/111 assertions across 56 requests; `/docs` returns 404 and the web image has no source maps.

## Phase 10: Release (done)

- Version 1.0.0 for every package, tagged `v1.0.0`.
- Release documentation: `README.md` (what SyncLab is, quickstart, where to read on), `docs/DEPLOYMENT.md` (local and HTTPS installs, settings, gVisor, demo accounts, upgrades, backups, operations), `docs/API.md` (REST endpoints, running code, the WebSocket protocols, document layout and close codes; the OpenAPI description already pointed to it), and `CHANGELOG.md`.
- Found while writing the deployment guide: the migrate service recreates any missing demo account with the known password on every start, so deleting the demo users on a public install was not enough. `.env.example` now documents `SEED_DEMO_DATA` and `SEED_DEMO_PASSWORD`, and the guide says to turn the seed off before going public.
- Found by building from a fresh clone: `.env.example` did not parse (a comment's literal `\n` had become a real line break before Phase 7, so `cp .env.example .env && docker compose up` failed), and it started with a byte-order mark. Both fixed; a fresh clone with `.env.example` as `.env` builds the server, worker and web images.

## Resuming

For source development, follow the complete [local setup in the README](../README.md#run-locally-from-source). In short: use Node.js 24, run `npm ci`, create `.env` from `.env.example` only if it is missing, start Postgres and Redis with both Compose files, then migrate and seed the database before `npm run dev`. Build the runtime images with `npm run runtimes:build` if you want to execute code with the local worker. Windows PowerShell can create a missing file with `if (-not (Test-Path .env)) { Copy-Item .env.example .env }`.

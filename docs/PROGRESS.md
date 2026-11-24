# Progress

Read this first when resuming work. Each phase ends with typecheck, lint and tests green, an update here, and one conventional commit.

## Status

| Phase | Title                 | State   |
| ----- | --------------------- | ------- |
| 0     | Foundation            | done    |
| 1     | Accounts and rooms    | done    |
| 2     | Sync server           | done    |
| 3     | Design foundations    | done    |
| 4     | App shell and screens | done    |
| 5     | Editor workspace      | next    |
| 6     | Whiteboard            | pending |
| 7     | Execution engine      | pending |
| 8     | Hardening             | pending |
| 9     | Verification          | pending |
| 10    | Release               | pending |

## Phase 0: Foundation (done)

- npm workspaces monorepo: `apps/server`, `apps/worker`, `apps/web`, `packages/shared`.
- Tooling: TypeScript 6 strict, ESLint 10 flat config with type-aware `strictTypeChecked`, Prettier, Husky + lint-staged, Vitest 5 projects, `.nvmrc`, `.editorconfig`, `.gitattributes`.
- Server: zod-validated env config, Fastify app factory, `/health` and `/ready`, request ids, graceful shutdown, Prisma 7 schema for the full data model.
- Worker: validated config, Redis connection, graceful shutdown (queue consumer arrives in Phase 7).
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

## Resuming

1. `npm install`
2. `cp .env.example .env`
3. `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis`
4. `npm run db:migrate -w @synclab/server` (from Phase 1)
5. `npm run db:seed -w @synclab/server` (demo users ada, grace, alan; password `synclab-demo-2026`)
6. `npm run dev`, then open http://localhost:3000

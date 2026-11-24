# Progress

Read this first when resuming work. Each phase ends with typecheck, lint and tests green, an update here, and one conventional commit.

## Status

| Phase | Title                 | State   |
| ----- | --------------------- | ------- |
| 0     | Foundation            | done    |
| 1     | Accounts and rooms    | done    |
| 2     | Sync server           | done    |
| 3     | Design foundations    | next    |
| 4     | App shell and screens | pending |
| 5     | Editor workspace      | pending |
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

## Resuming

1. `npm install`
2. `cp .env.example .env`
3. `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis`
4. `npm run db:migrate -w @synclab/server` (from Phase 1)
5. `npm run dev`

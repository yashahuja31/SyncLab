# Progress

Read this first when resuming work. Each phase ends with typecheck, lint and tests green, an update here, and one conventional commit.

## Status

| Phase | Title                 | State   |
| ----- | --------------------- | ------- |
| 0     | Foundation            | done    |
| 1     | Accounts and rooms    | next    |
| 2     | Sync server           | pending |
| 3     | Design foundations    | pending |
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
- `docker compose up -d --build` from `.env.example`: `GET https://localhost:8443/health` returns `{"status":"ok"}`, `/ready` returns `{"status":"ok","checks":{"redis":"ok","postgres":"ok"}}`, `http://localhost:8088/` returns 308 to HTTPS, and the SPA is served with the CSP header.

## Resuming

1. `npm install`
2. `cp .env.example .env`
3. `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis`
4. `npm run db:migrate -w @synclab/server` (from Phase 1)
5. `npm run dev`

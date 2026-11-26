# SyncLab: working notes for Claude Code

**Read `docs/PROGRESS.md` first.** It says which phase is in progress and how to resume.

## Commands

| Task                     | Command                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------- |
| Install                  | `npm install`                                                                         |
| Dev DB + Redis           | `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis` |
| Dev servers              | `npm run dev` (server :4000, web :3000, worker)                                       |
| Typecheck                | `npm run typecheck`                                                                   |
| Lint                     | `npm run lint`                                                                        |
| Unit + integration tests | `npm test`                                                                            |
| API (Postman/Newman)     | `npm run test:api` (stack must be up on :8088)                                        |
| Post-phase check         | `/phase-check` (test-writer, then test-runner + api-tester in parallel)               |
| E2E (stack on :8088)     | `npm run test:e2e` (`-- --update-snapshots` after an intended visual change)          |
| Sandbox (real Docker)    | `npm run runtimes:build`, then `npm run test:sandbox`                                 |
| Benchmark, Lighthouse    | `npm run bench:ws`, `npm run lighthouse` (stack on :8088)                             |
| Screenshots              | `npm run screenshots` (with `npm run dev` and the demo seed)                          |
| Prisma                   | `npm run db:migrate -w @synclab/server`, `npm run db:seed -w @synclab/server`         |
| Full stack               | `cp .env.example .env && docker compose up --build` then open http://localhost:8088   |

> Recreating services with plain `docker compose up` drops the dev port mappings. Pass both
> `-f docker-compose.yml -f docker-compose.dev.yml` when you also want tests or `npm run dev` to reach
> Postgres and Redis.

## Rules

- TypeScript strict everywhere; no `any`, no dead code, no leftover TODOs, no secrets.
- All shared types, zod schemas and constants go in `packages/shared`.
- No hard-coded colors in the web app: use the tokens in `apps/web/src/styles/tokens.css`.
- No CDNs. Fonts, Monaco workers and every other asset are bundled.
- Scripts are Node/TypeScript (run with `tsx`) so they work on Windows, macOS and Linux.
- Read the official docs (or the installed package's types) for every library API; versions are recent.
- Record non-obvious choices and any deviation from the spec in `docs/DECISIONS.md`.
- Never claim a test, benchmark or screenshot you did not produce. Benchmark numbers come only from `scripts/bench-ws.ts`.
- After each phase: typecheck, lint and tests green, update `docs/PROGRESS.md`, one conventional commit.

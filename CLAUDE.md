# SyncLab: repository notes for Claude Code

Start with [README.md](README.md) for the current project overview and local setup. [docs/PROGRESS.md](docs/PROGRESS.md) is the historical implementation log; all planned phases are complete.

## Requirements and local development

Use Node.js 24 (`.nvmrc`), npm, and Docker with its daemon running. `npm ci` installs the locked dependencies. Create `.env` from `.env.example` only if it is missing (`if (-not (Test-Path .env)) { Copy-Item .env.example .env }` in PowerShell), then start the local database and cache:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
npm run db:migrate -w @synclab/server
npm run db:seed -w @synclab/server
npm run dev
```

The app opens at http://localhost:3000. Build the sandbox runtime images with `npm run runtimes:build` when testing code execution from the local worker. For complete setup steps and the full Docker Compose mode, see [README.md](README.md).

## Commands

| Task                            | Command                                                                                                  |
| ------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Install locked dependencies     | `npm ci`                                                                                                 |
| Start dev Postgres + Redis      | `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis`                    |
| Start dev servers               | `npm run dev` (API :4000, web :3000, worker)                                                             |
| Build                           | `npm run build`                                                                                          |
| Typecheck / lint / format check | `npm run typecheck`; `npm run lint`; `npm run format:check`                                              |
| Unit + integration tests        | `npm test` (Postgres and Redis must be running)                                                          |
| Post-phase review               | `/phase-check` (Claude Code command in `.claude/commands/phase-check.md`)                                |
| API (Postman/Newman)            | `npm run test:api` (full stack on :8088)                                                                 |
| E2E                             | `npm run test:e2e` (full stack on :8088); append `-- --update-snapshots` after an intended visual change |
| Sandbox (real Docker)           | `npm run runtimes:build`, then `npm run test:sandbox`                                                    |
| Benchmark / Lighthouse          | `npm run bench:ws`; `npm run lighthouse` (full stack on :8088)                                           |
| Screenshots                     | `npm run screenshots` (dev servers and demo seed; default web URL :3000)                                 |
| Prisma                          | `npm run db:migrate -w @synclab/server`; `npm run db:seed -w @synclab/server`                            |
| Full Compose stack              | Copy `.env.example` to `.env`, then `docker compose up --build`; open http://localhost:8088              |

> The development override publishes Postgres and Redis on localhost for `npm run dev` and the
> integration tests. Keep both `-f` options when starting those services. The full Compose stack
> uses the default file and serves HTTP on port 8088.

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

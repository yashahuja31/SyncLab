# SyncLab: working notes for Claude Code

**Read `docs/PROGRESS.md` first.** It says which phase is in progress and how to resume.

## Commands

| Task                     | Command                                                                               |
| ------------------------ | ------------------------------------------------------------------------------------- |
| Install                  | `npm install`                                                                         |
| Dev DB + Redis           | `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis` |
| Dev servers              | `npm run dev` (server :4000, web :5173, worker)                                       |
| Typecheck                | `npm run typecheck`                                                                   |
| Lint                     | `npm run lint`                                                                        |
| Unit + integration tests | `npm test`                                                                            |
| E2E                      | `npm run test:e2e`                                                                    |
| Prisma                   | `npm run db:migrate -w @synclab/server`, `npm run db:seed -w @synclab/server`         |
| Full stack               | `cp .env.example .env && docker compose up --build` then open https://localhost:8443  |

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

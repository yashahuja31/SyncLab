# Testing

How SyncLab is tested, how to run each suite, and the latest results. Every number here comes from a real run in this repository; the date is given with it.

## Suites

| Suite                   | Command                                                     | Needs                                                                                                      | What it covers                                                                                                                                                                                                                                                                           |
| ----------------------- | ----------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unit and integration    | `npm test` (coverage: `npm run test:coverage`)              | Postgres and Redis (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis`) | Vitest projects: `shared` (schemas, project paths), `server-unit`, `server-int` (`*.itest.ts`: the real API, sync server and BullMQ against Postgres and Redis), `worker-unit` (executor, tar, capture, outcomes), `web` (jsdom: components, pages, the Yjs project model, uploads, zip) |
| Sandbox                 | `npm run test:sandbox`                                      | Docker and the runtime images (`npm run runtimes:build`)                                                   | Real programs in real containers: every language's starter template, compile errors, multi-file projects, and hostile programs (memory and fork bombs, network, filesystem, privileges, huge output, compile bomb). No container may be left after any test.                             |
| API (Postman)           | `npm run test:api`                                          | The Docker stack on :8088                                                                                  | The REST API end to end through the reverse proxy, including a Python project run in the sandbox                                                                                                                                                                                         |
| End to end (Playwright) | `npm run test:e2e`                                          | The Docker stack on :8088 (or `E2E_BASE_URL`)                                                              | Two people in one room in real browsers: create, invite and join, live co-editing, project files, a sandboxed run seen by both, drawing, a role change to viewer, language switching, theme; the landing page’s interactive sections; accessibility (axe); visual snapshots              |
| Accessibility           | part of `npm run test:e2e`                                  | as above                                                                                                   | axe-core with the WCAG 2.0/2.1 A and AA rules on the landing, sign-in, sign-up, not-found, rooms, settings and room screens, in light and dark. Serious and critical violations fail the suite; minor and moderate ones are printed.                                                     |
| Visual                  | part of `npm run test:e2e`                                  | as above                                                                                                   | Sign-in, sign-up and not-found in light and dark. Baselines live in `e2e/__screenshots__` per platform; refresh with `npm run test:e2e -- --update-snapshots` after an intended change.                                                                                                  |
| WebSocket benchmark     | `npm run bench:ws`                                          | The Docker stack on :8088 (or `BENCH_BASE_URL`)                                                            | Join time and edit latency for many clients in one room; writes `bench/results.json`                                                                                                                                                                                                     |
| Lighthouse              | `npm run lighthouse`                                        | The Docker stack on :8088 (or `LIGHTHOUSE_BASE_URL`)                                                       | Performance, accessibility, best practices and SEO of the public pages on mobile and desktop; writes `bench/lighthouse.json`                                                                                                                                                             |
| Static checks           | `npm run typecheck`, `npm run lint`, `npm run format:check` | none                                                                                                       | TypeScript strict, ESLint with no warnings allowed, Prettier                                                                                                                                                                                                                             |

The Playwright, Postman, benchmark and Lighthouse runs register their own temporary users and delete them, with their rooms, when they finish. They never use the seeded demo accounts. `npm run screenshots` (against `npm run dev`) is the one script that signs in as the demo users, and it restores what it changes.

Sign-in and sign-up are limited to `AUTH_RATE_PER_MIN` (10) per IP, so the end-to-end suite signs each test user up once and keeps one browser context per user for the whole run; refresh tokens rotate, so two contexts sharing one cookie would look like a stolen token.

## Running suites locally

For unit and integration tests, use Node.js 24, install dependencies, and start the development database and Redis with the host-port override. The commands create `.env` only when it is missing; keep and review an existing file. In Windows PowerShell, use `if (-not (Test-Path .env)) { Copy-Item .env.example .env }` for the copy step.

```sh
npm ci
[ -f .env ] || cp .env.example .env
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
npm test
```

The integration suite creates and migrates a separate `<database>_test` PostgreSQL database and uses Redis database 15. It does not use the seeded development database. To run browser, API, sandbox, or performance checks, see each suite's requirements above; Playwright, Postman, benchmark, and Lighthouse target the full Docker stack on port 8088 by default.

When finished with the local test services, stop them while keeping their data volumes:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml down
```

## Latest results

### Suites (2026-11-26)

| Suite                     | Result                                                                                             |
| ------------------------- | -------------------------------------------------------------------------------------------------- |
| Unit and integration      | 694/694 tests in 67 files; coverage 89.4% statements, 79.3% branches, 91.8% functions, 90.7% lines |
| Sandbox (real containers) | 31/31 (2026-11-25)                                                                                 |
| API (Postman)             | 111/111 assertions across 56 requests                                                              |
| End to end (Playwright)   | 22/22 (collaboration 7, landing 3, appearance 2, accessibility 4, visual 6)                        |
| Static checks             | typecheck, lint (no warnings) and format clean                                                     |

### WebSocket benchmark (2026-11-25)

`npm run bench:ws` against the Docker stack: 4 users × 8 connections = 32 clients in one room, 500 edits from random clients 20 ms apart. Machine: Windows 11, Intel Core i7-1165G7 (8 threads), 16 GB, Node 24.22.1; the stack ran in Docker Desktop on the same machine.

| Measure                                    | p50    | p95     | p99     | max     |
| ------------------------------------------ | ------ | ------- | ------- | ------- |
| Edit latency, sender to every other client | 7.3 ms | 17.4 ms | 43.4 ms | 73.0 ms |
| Join (ticket, upgrade, first full sync)    | 101 ms | 187 ms  | 194 ms  | 194 ms  |

15,500 of 15,500 deliveries arrived (none lost), about 1,010 deliveries per second. Full output: `bench/results.json`.

### Lighthouse (2026-11-26, after the interactive landing page)

`npm run lighthouse` against the Docker stack (production build behind Caddy), Lighthouse 12.6.1 in Playwright's Chromium:

| Page     | Device  | Performance | Accessibility | Best practices | SEO | FCP   | LCP   | TBT    |
| -------- | ------- | ----------- | ------------- | -------------- | --- | ----- | ----- | ------ |
| `/`      | mobile  | 77          | 100           | 100            | 100 | 3.4 s | 4.5 s | 106 ms |
| `/`      | desktop | 99          | 100           | 100            | 100 | 0.7 s | 0.9 s | 0 ms   |
| `/login` | mobile  | 85          | 100           | 100            | 100 | 3.1 s | 3.4 s | 120 ms |
| `/login` | desktop | 99          | 100           | 100            | 100 | 0.7 s | 0.7 s | 0 ms   |

Performance varies between runs on this machine because other work shares the CPU (runs on 2026-11-25, before the landing page grew, gave 54–78 for `/` on mobile and 75–91 for `/login` on desktop); accessibility, best practices and SEO were 100 in every run after the fixes below. Mobile performance is limited by the app being rendered in the browser: on Lighthouse's throttled phone, the first paint waits for React to load. Pre-rendering the public pages would be the next step.

Fixed while measuring: the theme toggle loaded the segmented control and its animation library on every page (about 53 KB); zod's code-generation probe was blocked by the CSP and logged a violation (it now runs in jitless mode, set before any module loads); there was no `robots.txt`; React Router warned about a missing first-load fallback.

### Accessibility fixes found by axe (2026-11-25)

The first axe run failed on: readable text in the tertiary grey (3.0–4.1:1; the search button label, the 404 code, the "Run uses …" hint, the "Output was cut off." note), segmented-control labels in the secondary grey on their grey track (4.25:1), editor line numbers in dark mode (4.09:1), and the account menu button, whose accessible name did not contain the name and username it shows (WCAG 2.5.3). All are fixed; the suite now reports no violations of any impact on the audited screens.

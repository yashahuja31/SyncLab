# SyncLab

SyncLab is a self-hosted collaborative programming workspace. A room gives a team one shared project, one real-time code editor, a whiteboard, and a console for running programs. Members can edit together, join as viewers, work through a temporary network interruption, and see the same execution results.

![SyncLab project tree, collaborative editor, run console, and whiteboard](docs/screenshots/workspace-desktop-light.png)

> **At a glance:** React + Vite web app · Fastify + TypeScript API · Yjs real-time sync · PostgreSQL persistence · Redis queue and coordination · Docker-based execution sandboxes · 10 languages.

## Contents

- [What the project does](#what-the-project-does)
- [Architecture](#architecture)
- [Supported languages](#supported-languages)
- [Run with Docker Compose](#run-with-docker-compose)
- [Run locally from source](#run-locally-from-source)
- [Commands and checks](#commands-and-checks)
- [API and developer information](#api-and-developer-information)
- [Configuration](#configuration)
- [Security model](#security-model)
- [Repository layout](#repository-layout)
- [Documentation](#documentation)

## What the project does

SyncLab is organized around **rooms**. A room is both a collaboration space and a project: members share its file tree, source code, whiteboard, and run history. The room owner can invite people and choose whether each member can edit or only view.

### Accounts, rooms, and roles

- Sign in with a built-in SyncLab account, or optionally connect Clerk for identity management. Clerk is disabled when its keys are empty; a Clerk service is not required for a local install.
- Create rooms, share invite links, regenerate or disable links, and manage membership from the room.
- Owners manage members and room settings. Editors change files, draw, and run programs. Viewers receive live updates and can inspect the workspace, but the server rejects their document writes and run requests.
- Profile, editor preferences, theme, and accent color are saved per account.

### Shared project and editor

- Monaco edits the shared Yjs document. Cursors, selections, display names, presence colors, and the open file are shared with the room.
- The project file tree supports files and folders, rename, move, delete, file or folder upload, and ZIP download. A file can be opened by multiple members; the file list shows who has it open.
- Yjs merges edits made while a browser is offline when it reconnects. The client obtains a fresh, single-use room ticket for every connection.
- Rooms created with a single starter file remain compatible with the project tree. In a one-file room, switching languages saves that file’s draft for each language and restores it when switching back. In a multi-file project, the language picker changes the open file’s extension without replacing the project with a template.

### Whiteboard

The shared canvas supports rectangles, ellipses, lines, arrows, text, and freehand strokes. Members can select and move shapes, change colors, undo or redo their own work, pan and zoom, see live pointers, and export the board as PNG or SVG. Viewers can navigate and export the board but cannot edit it.

### Running programs

The Run action executes the open source file together with the rest of the project and optional standard input. Results are broadcast to every room member and stored in a short recent-history list. Use the run-history selector to inspect earlier outputs. `Ctrl+Enter` (or `⌘+Enter` on macOS) runs the current program.

Each execution uses a fresh container. Compiled languages build in a separate constrained container before the program runs. Runs have wall-clock, memory, CPU, process, file, and output limits; containers have no network, a read-only root filesystem, no Linux capabilities, and an unprivileged user. See [Security](docs/SECURITY.md) for the controls and their limits.

### Coding assistant (preview)

Open the **Assistant** dock on the right side of a room to ask about the project. Choose an assistant mode—Ask, Explain, Review, Fix, or Suggest tests—and connect an OpenAI, Anthropic, or Google Gemini API key. The key is encrypted by the server and belongs to the account that added it. By default only that account can use the connection; its owner can share it with the current room or selected room members. Room shares are revoked if the connection owner leaves or is removed from that room.

The assistant receives up to 160 KB of the current project files with each prompt, starting with the open file. Provider requests can include private source code, so the UI identifies this before you connect. Assistant replies do not run commands. Fix mode can offer a code block to replace the file it was generated for; replacement requires confirmation and warns if the file changed while the answer was being generated.

To save API connections, set `AI_CREDENTIALS_KEY` in `.env` to a fresh 32-byte base64 key, generated with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64'))"`, then restart the server. Keep this key backed up and private; losing it makes saved provider keys unreadable. GitHub Copilot SDK login and external custom-agent discovery are not part of this preview.

## Architecture

The browser connects through Caddy in the full Compose install. The web app is a static React SPA; the API handles accounts, room permissions, REST requests, and WebSockets. The worker consumes queued executions and starts isolated containers through a restricted Docker socket proxy.

```mermaid
flowchart LR
  Browser[Browser: React, Monaco, Yjs, whiteboard]
  Proxy[Caddy reverse proxy]
  Web[Static web app]
  API[Fastify API and WebSocket server]
  DB[(PostgreSQL)]
  Redis[(Redis)]
  Worker[BullMQ worker]
  SocketProxy[Restricted Docker socket proxy]
  Sandbox[Fresh no-network sandbox]

  Browser --> Proxy
  Proxy --> Web
  Proxy --> API
  API --> DB
  API --> Redis
  Redis --> Worker
  Worker --> SocketProxy
  SocketProxy --> Sandbox
  Sandbox --> Worker
  Worker --> Redis
  Redis --> API
  API --> Browser
```

| Service        | Technology                                   | Role                                                                                                                     |
| -------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `web`          | React 19, Vite, TypeScript, Monaco           | Browser application, editor, project tree, whiteboard, settings, and landing page                                        |
| `server`       | Node.js 24, Fastify, Prisma, Yjs, WebSockets | REST API, account and room authorization, live document sync, room events, and run admission                             |
| `worker`       | Node.js 24, BullMQ, Dockerode                | Queue consumer, compiler and runner orchestration, result capture, and orphan cleanup                                    |
| `shared`       | TypeScript, Zod                              | API schemas, event types, role rules, language definitions, starter templates, and project validation shared by the apps |
| `postgres`     | PostgreSQL 17                                | Durable accounts, rooms, memberships, preferences, refresh-token hashes, and Yjs snapshots/updates                       |
| `redis`        | Redis 8                                      | BullMQ queue, rate limits, one-time WebSocket tickets, cross-instance room events, and expiring run history              |
| `proxy`        | Caddy 2                                      | HTTP entry point, optional public HTTPS, request routing, and WebSocket upgrades                                         |
| `docker-proxy` | Docker socket proxy                          | Exposes only the container and image operations the worker needs                                                         |

The browser uses two room sockets: `/ws/:roomId` for Yjs document and awareness sync, and `/events/:roomId` for membership changes and execution status. Both use a short-lived, single-use ticket obtained from the REST API; the API access token is never put in the WebSocket URL.

PostgreSQL is the source of durable project state. Redis data is temporary: queue state, tickets, rate limits, and recent run metadata expire. Losing Redis can lose queued or recent runs, but it does not remove accounts or saved room documents.

## Supported languages

| Language   | Execution style                         | Runtime image |
| ---------- | --------------------------------------- | ------------- |
| Python     | Run directly                            | `python`      |
| JavaScript | Run directly                            | `javascript`  |
| TypeScript | Run directly with Node’s type stripping | `javascript`  |
| Java       | Compile, then run                       | `java`        |
| C          | Compile, then run                       | `cpp`         |
| C++        | Compile, then run                       | `cpp`         |
| C#         | Compile, then run                       | `csharp`      |
| Go         | Compile, then run                       | `go`          |
| Rust       | Compile, then run                       | `rust`        |
| PHP        | Run directly                            | `php`         |

C and C++ share a compiler image, as do JavaScript and TypeScript, so the ten languages use eight images. Each language has a starter template and an entry-file convention; the project tree can also include helper modules and data files. The API limits each room to 500 project entries, 2,000 whiteboard shapes, a 256 KB project source payload, and 16 KB of standard input by default. See `.env.example` and [API](docs/API.md) for the complete schemas and configurable limits.

## Run with Docker Compose

This mode runs the complete application in containers behind Caddy. It requires Docker Engine 24 or later with Docker Compose v2. Plan for about 4 GB of RAM to run the app and a few jobs, and about 6 GB of disk for the application and language images. The first build downloads base images and packages.

Create `.env` from the example **only if it does not already exist**.

```sh
# macOS / Linux
[ -f .env ] || cp .env.example .env
```

In Windows PowerShell:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Review the file before first startup. Set a private, URL-safe `POSTGRES_PASSWORD` and a randomly generated `JWT_SECRET`. A password manager can generate the JWT secret; if Node.js is installed, this command generates one:

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

Start the full stack:

```sh
docker compose up --build
```

For a public team session, start Docker Desktop and run `npm start` from the repository root (requires Python 3 and a configured `.env`). It starts the terminal-enabled stack, creates or reuses the Cloudflare tunnel, updates the allowed origin, and prints the team link after the public readiness check passes. Run it again after restarting Docker to pick up a rotated tunnel URL. For remote project previews, enable `TERMINAL_QUICK_PREVIEW` and configure the frame origin as described below.

Open [http://localhost:8088](http://localhost:8088). Caddy serves plain HTTP on localhost by default. On the first start, Compose builds the web, server, worker, and eight runtime images; a one-shot migration service updates the database and seeds the demo accounts.

The demo users are `ada`, `grace`, and `alan`; the example password is `synclab-demo-2026`. Demo seeding is enabled in `.env.example` and runs on each stack start, recreating missing demo users. Before sharing or publishing the service, set `SEED_DEMO_DATA=false`, use your own secrets, and remove any seeded demo accounts. For HTTPS, LAN access, upgrades, backups, and production settings, follow [Deployment](docs/DEPLOYMENT.md).

Stop the foreground stack with Ctrl+C. `docker compose down` removes containers and keeps volumes. `docker compose down -v` also deletes the PostgreSQL, Redis, and Caddy volumes and their stored state.

## Run locally from source

This mode runs the web app, API, and worker as local Node processes. PostgreSQL and Redis run in Docker. You need Node.js 24 (the version in `.nvmrc`), npm, and Docker with its daemon running.

### 1. Install dependencies and prepare configuration

```sh
npm ci

# macOS / Linux: create .env only if it is missing
[ -f .env ] || cp .env.example .env
```

In PowerShell, create a missing `.env` with:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
```

Keep and review an existing `.env`; the example file uses local-only database credentials and ports. If you change `POSTGRES_PASSWORD` for source development, update its password in `DATABASE_URL` too. If you change the database or Redis host ports, update `POSTGRES_HOST_PORT` / `REDIS_HOST_PORT` and the matching URLs together.

### 2. Start the local database and cache

Use both Compose files so the host processes can reach the published ports:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
```

The defaults are Postgres at `127.0.0.1:55432` and Redis at `127.0.0.1:56379`. The database and cache keep their named volumes when stopped.

### 3. Apply migrations and seed demo data

```sh
npm run db:migrate -w @synclab/server
npm run db:seed -w @synclab/server
```

The migration command applies local development migrations. The seed creates `ada`, `grace`, and `alan` with sample rooms unless `SEED_DEMO_DATA=false` is set.

### 4. Build runtime images if you want to run code

The local worker needs the runtime images in the local Docker daemon. This step is optional if you only want to work on the UI or API:

```sh
npm run runtimes:build
```

### 5. Start the app

```sh
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Vite serves the web app and proxies `/api`, `/ws`, and `/events` to the API at port 4000. The worker connects to Redis and the local Docker daemon. Stop the three Node processes with Ctrl+C, then stop the database and cache:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml down
```

### React projects in the room terminal

Set `TERMINAL_SECRET` in the root `.env` to a separate random secret of at least 32 characters. Start the optional service with `docker compose --profile terminal up -d --build terminal-broker`, then restart the API to load the secret. This works alongside the source development stack. For the full Compose app, run `docker compose --profile terminal up -d --build`.

In a room, owners and editors can open **Project terminal → Start terminal**. The shell opens in the folder containing `package.json` when the project has one manifest. Run `npm install`, then your project's `npm run dev` or `npm start`. Select **Preview** in the terminal to view the app in the room, or **Open site** in the room toolbar to select the same preview in the editor. SyncLab tries common dev-server ports first and discovers a local HTML server if the framework chooses another port. Keep the terminal session running while viewing the site. **Sync room files** copies editor changes into the running session. **Import new files** adds new source files from the session to the room, preserving existing editor files. Installed dependencies, hidden files and binary assets are skipped. Other terminal edits and installed packages live in the private session until it ends. Sessions expire after one hour, or about 90 seconds after the room stops renewing them.

The terminal can download public npm packages. Each session uses a separate container with a read-only root, temporary project storage and loopback networking. A read-only registry proxy supplies packages. Shell and preview are served from separate random hostnames under `*.localhost:9471`. Treat those URLs as private while the session is open. For remote use, configure `TERMINAL_PUBLIC_URL` for a separate preview domain, set `TERMINAL_FRAME_ORIGIN` to its wildcard origin, and reverse proxy that wildcard over HTTPS to port 9471 with the original Host header and WebSocket upgrades. Port 9470 is for the API and stays private.

For a forwarded room without a wildcard domain, keep the localhost terminal URL, include the room’s HTTPS origin in `CORS_ORIGINS`, enable `TERMINAL_QUICK_PREVIEW=true`, and append `https://*.trycloudflare.com` to `TERMINAL_FRAME_ORIGIN`. The terminal uses a WebSocket on the room origin. Each remote project preview gets a temporary public Cloudflare URL that expires when the session ends.

### Local URLs and ports

| Service                   | Local address                           | Notes                                                                                 |
| ------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------- |
| Web app in source mode    | `http://localhost:3000`                 | Vite development server                                                               |
| API in source mode        | `http://localhost:4000`                 | API docs at `/docs` in development; health routes at `/health` and `/ready`           |
| Full Compose app          | `http://localhost:8088`                 | Caddy serves the SPA and proxies API and WebSocket traffic                            |
| Full Compose HTTPS port   | `https://localhost:8443`                | Not used by the default HTTP Caddy configuration; public HTTPS setup is in Deployment |
| PostgreSQL in source mode | `localhost:55432`                       | Published only by `docker-compose.dev.yml`                                            |
| Redis in source mode      | `localhost:56379`                       | Published only by `docker-compose.dev.yml`                                            |
| Worker metrics            | `localhost:9465` in the Compose network | Internal metrics endpoint; not routed through Caddy                                   |

### Common local setup issues

- **The app cannot connect to Postgres or Redis:** start them with both `-f docker-compose.yml -f docker-compose.dev.yml` options and check that the ports in `.env` match the override.
- **The API exits during startup:** check the error for missing or invalid required values, especially `DATABASE_URL`, `REDIS_URL`, and a 32-character-or-longer `JWT_SECRET`.
- **Run reports a missing runtime image:** run `npm run runtimes:build` from source mode, or start the full Compose stack with `--build`.
- **Sign-in does not work at a LAN IP over HTTP:** secure cookies are supported on `localhost`; use HTTPS when connecting from another device or host name.
- **A port is already in use:** change `HTTP_PORT` / `HTTPS_PORT` for the full Compose stack, or update the dev ports and connection URLs in `.env` together.

## Commands and checks

Run commands from the repository root.

| Command                   | Purpose                                                        | Requirements                                                                          |
| ------------------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `npm ci`                  | Install locked dependencies                                    | Node.js 24 and npm                                                                    |
| `npm run dev`             | Start the API, worker, and web development processes           | `.env`, Postgres, Redis                                                               |
| `npm run build`           | Build shared code and the production web, API, and worker apps | Dependencies installed                                                                |
| `npm run typecheck`       | Type-check every workspace                                     | Dependencies installed                                                                |
| `npm run lint`            | Run ESLint; warnings fail                                      | Dependencies installed                                                                |
| `npm run format:check`    | Check Prettier formatting                                      | Dependencies installed                                                                |
| `npm test`                | Run all Vitest projects, including server integration tests    | Postgres and Redis; integration tests use a separate `_test` database and Redis DB 15 |
| `npm run test:unit`       | Run the unit-test projects                                     | Redis is needed by the server app factory used in the route tests                     |
| `npm run test:coverage`   | Run Vitest with coverage                                       | Postgres and Redis                                                                    |
| `npm run test:e2e`        | Run Playwright browser scenarios                               | Full Compose stack, including runtime images                                          |
| `npm run test:api`        | Run the Postman/Newman API collection                          | Full Compose stack at port 8088; Newman is invoked with `npx`                         |
| `npm run runtimes:build`  | Build the eight language runtime images                        | Docker daemon                                                                         |
| `npm run test:sandbox`    | Run programs and hostile-input checks in real containers       | Docker daemon and built runtime images                                                |
| `npm run bench:ws`        | Measure WebSocket join and edit latency                        | Full stack at port 8088 by default                                                    |
| `npm run lighthouse`      | Measure public page quality                                    | Full stack at port 8088 by default                                                    |
| `npm run screenshots`     | Capture the seeded demo app at desktop and phone sizes         | Source-mode app and demo seed; default URL is port 3000                               |
| `npm run screenshots:dev` | Capture the local development UI                               | Vite dev server                                                                       |
| `npm run icons`           | Generate app and social icons                                  | Dependencies installed                                                                |

Some commands accept a base URL override; see [Testing](docs/TESTING.md). The Compose stack builds runtime images itself; the standalone `runtimes:build` command is for a worker running outside Compose.

## API and developer information

The API uses shared Zod request and response schemas from `packages/shared`. OpenAPI JSON and Swagger UI are available at `http://localhost:4000/docs` when running in development. The production Compose environment disables the docs by default; set `API_DOCS=true` to enable them deliberately.

| Interface             | Path              | Purpose                                                                                   |
| --------------------- | ----------------- | ----------------------------------------------------------------------------------------- |
| REST API              | `/api/...`        | Authentication, profile, preferences, rooms, memberships, invites, execution, and history |
| Yjs WebSocket         | `/ws/:roomId`     | Shared code, project files, whiteboard state, and presence                                |
| Room events WebSocket | `/events/:roomId` | Member, role, room, and execution events                                                  |
| Liveness              | `/health`         | Confirms the server process is responding                                                 |
| Readiness             | `/ready`          | Checks that PostgreSQL and Redis are available                                            |

Representative endpoints include:

- `POST /api/auth/register`, `POST /api/auth/login`, and `POST /api/auth/refresh`
- `GET /api/rooms`, `POST /api/rooms`, `GET /api/rooms/:id/members`
- `POST /api/rooms/:id/ws-ticket` for a single-use WebSocket ticket
- `POST /api/rooms/:id/execute` and `GET /api/rooms/:id/executions`

See [API](docs/API.md) for request schemas, auth and CSRF conventions, execution payloads, event formats, and WebSocket close codes. The Postman collection is in `postman/`.

## Configuration

`.env.example` is the install template and documents the main operator settings. The server and worker validate their configuration on startup. The detailed settings guide is [Deployment](docs/DEPLOYMENT.md), and the full schemas are in `apps/server/src/config.ts` and `apps/worker/src/config.ts`.

| Setting                                                                               | What it controls                                                                            |
| ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB`                                   | PostgreSQL initialization                                                                   |
| `DATABASE_URL`, `REDIS_URL`                                                           | Connections from local development processes; Compose overrides them for container services |
| `JWT_SECRET`                                                                          | Signing key for short-lived access tokens; use at least 32 random characters                |
| `AI_CREDENTIALS_KEY`                                                                  | Optional base64-encoded 32-byte key for encrypting saved assistant API credentials          |
| `COOKIE_SECURE`, `CORS_ORIGINS`, `HTTP_PORT`, `HTTPS_PORT`                            | Browser session and network entry settings                                                  |
| `SEED_DEMO_DATA`, `SEED_DEMO_PASSWORD`                                                | Whether demo accounts are created and what password they receive                            |
| `API_DOCS`                                                                            | Whether production serves Swagger UI and OpenAPI                                            |
| `VITE_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`                                      | Optional Clerk authentication                                                               |
| `MAX_*`, `*_RATE_PER_MIN`, `WS_MAX_MESSAGES_PER_SEC`                                  | API, room, project, and real-time connection limits                                         |
| `EXECUTION_TIMEOUT_MS`, `EXECUTION_MEMORY_MB`, `EXECUTION_CPUS`, `WORKER_CONCURRENCY` | Worker and sandbox capacity                                                                 |
| `SANDBOX_RUNTIME`                                                                     | Docker runtime (`runc` by default; optionally `runsc` with gVisor installed)                |

## Security model

SyncLab accepts user-authored programs, so execution isolation is a core part of the design. The worker runs each compile or program step in a new no-network container with a read-only root, size-limited temporary filesystem, dropped Linux capabilities, `no-new-privileges`, an unprivileged UID, and CPU, memory, process, time, and output limits. The worker reaches Docker only through a restricted socket proxy. gVisor is an optional additional boundary for hosts that have `runsc` installed.

Room permissions are checked by the API and WebSocket server. A viewer’s writes are rejected on the server even if they bypass the browser UI. Passwords are hashed with Argon2id; refresh tokens are stored as hashes and rotate on use; cookie-authenticated requests use a CSRF token. Production builds omit source maps, and API documentation is disabled unless explicitly enabled.

Containers share the host kernel unless gVisor is configured. Keep Docker and the host patched, and do not expose the default demo accounts or development port mappings to an untrusted network. See [Security](docs/SECURITY.md) and [Deployment](docs/DEPLOYMENT.md) before publishing a server.

## Repository layout

```text
apps/
  web/       React SPA, pages, room workspace, editor, whiteboard, console
  server/    Fastify API, auth, rooms, execution admission, Yjs and room-event sockets
  worker/    BullMQ consumer and Docker sandbox driver
packages/
  shared/    Shared schemas, events, language templates, roles, project and shape rules
runtimes/    Eight isolated language images and their runner entry points
infra/       Caddy configurations for local HTTP and public HTTPS
scripts/     Runtime builds, screenshots, WebSocket benchmark, Lighthouse, icon generation
postman/     API collection and local test environment
e2e/         Playwright collaboration, accessibility, appearance, and landing page scenarios
bench/       Recorded WebSocket and Lighthouse output
docs/        API, architecture, deployment, design, progress, security, and test guides
```

The packages are npm workspaces. `@synclab/shared` exports TypeScript source in development and built JavaScript in production. Prisma schema and migrations live in `apps/server/prisma/`.

## Documentation

Use the [documentation index](docs/README.md) to navigate the project guides.

| Guide                                           | What it explains                                                            |
| ----------------------------------------------- | --------------------------------------------------------------------------- |
| [Architecture](docs/ARCHITECTURE.md)            | Services, data model, synchronization, persistence, and execution flows     |
| [API](docs/API.md)                              | REST endpoints, validation, execution requests, WebSockets, and close codes |
| [Deployment](docs/DEPLOYMENT.md)                | HTTPS, settings, demo accounts, upgrades, backups, and operations           |
| [Security](docs/SECURITY.md)                    | Threat model, sandbox controls, account and browser protections             |
| [Testing](docs/TESTING.md)                      | Test suites, infrastructure requirements, and recorded results              |
| [Design system](docs/DESIGN.md)                 | Tokens, colors, themes, typography, motion, and accessibility               |
| [Decision log](docs/DECISIONS.md)               | Rationale for important design and implementation choices                   |
| [Progress log](docs/PROGRESS.md)                | Historical implementation phases and release status                         |
| [Visual review log](docs/screenshots/REVIEW.md) | Screenshot review findings and fixes                                        |
| [Changelog](CHANGELOG.md)                       | Release notes                                                               |

## License

SyncLab is released under the MIT License. See [LICENSE](LICENSE).

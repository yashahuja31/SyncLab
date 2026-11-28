# Deployment

SyncLab runs as one Docker Compose project. This guide covers a local or LAN install, a public install with HTTPS, the settings that matter, upgrades, backups and operations. Read `docs/SECURITY.md` for what the sandbox protects and what it does not.

## Requirements

- Docker Engine 24+ with Compose v2. Docker Desktop on Windows and macOS works for local development and testing.
- About 4 GB of RAM for the stack and a few runs at a time, and about 6 GB of disk for the images (the ten language runtimes are most of it).
- A Linux host for a public install. Runs share the host kernel; keep it patched, and consider gVisor (below).

To run the web app, API, and worker from source instead of in containers, use Node.js 24 and npm. The [README](../README.md#run-locally-from-source) has the step-by-step local development setup.

## Local Docker Compose install

```sh
# macOS / Linux: create .env only if it is missing
[ -f .env ] || cp .env.example .env
# edit .env: set POSTGRES_PASSWORD and JWT_SECRET (32+ random characters)
docker compose up --build
```

In Windows PowerShell, create the file with `if (-not (Test-Path .env)) { Copy-Item .env.example .env }`. If `.env` already exists, keep it and review its settings instead of replacing it.

Open http://localhost:8088. The first start builds the server, worker, web, and eight sandbox runtime images, applies database migrations, and seeds three demo accounts (`ada`, `grace`, and `alan`; default password `synclab-demo-2026`) with sample rooms. Disable the demo seed and remove the demo accounts before other people can reach the site (see [Demo accounts](#demo-accounts)).

The default Caddy configuration serves plain HTTP and is intended for local access at `localhost`. Browsers accept the `Secure` session cookie on `http://localhost`, but not on a LAN IP or other host name. Use HTTPS for LAN access from another device and for every public deployment.

## Public, with HTTPS

1. Point a DNS name at the server and open ports 80 and 443.
2. In `.env`:

   ```sh
   CADDY_FILE=./infra/caddy/Caddyfile.tls
   SITE_ADDRESS=synclab.example.edu
   CADDY_TLS=you@example.edu        # Let's Encrypt account email; "internal" uses Caddy's own CA
   HTTP_PORT=80
   HTTPS_PORT=443
   CORS_ORIGINS=https://synclab.example.edu
   COOKIE_SECURE=true
   TRUST_PROXY=true
   ```

3. `docker compose up -d --build`. Caddy obtains and renews the certificate and sends HSTS.

Only Caddy publishes ports. Postgres, Redis, the Docker socket proxy and the worker stay on internal networks; never publish Redis, because the worker trusts the jobs it finds there. `docker-compose.dev.yml` publishes Postgres and Redis on `127.0.0.1` for development only; do not use it on a server.

## Settings

The server and worker validate their configuration at startup and report invalid values. `.env.example` documents the environment variables intended for normal installation and their sample values; additional optional tuning settings and their defaults are defined in `apps/server/src/config.ts` and `apps/worker/src/config.ts`. The settings most deployments should review are:

| Variable                                                            | Default               | Notes                                                                                                     |
| ------------------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------- |
| `POSTGRES_PASSWORD`                                                 | (required)            | Used by Postgres and in the server's `DATABASE_URL`                                                       |
| `JWT_SECRET`                                                        | (required)            | At least 32 characters; changing it signs everyone out                                                    |
| `AI_CREDENTIALS_KEY`                                                | empty                 | Optional base64-encoded 32-byte key; required to save BYOK assistant credentials                          |
| `COOKIE_SECURE`                                                     | `true` in the example | Must be `true` in production (the server refuses to start otherwise)                                      |
| `CORS_ORIGINS`                                                      | localhost             | The public origin(s), comma separated                                                                     |
| `REST_RATE_PER_MIN`                                                 | `300`                 | Global per-IP REST request limit; the auth and run endpoints have additional limits                       |
| `API_DOCS`                                                          | off in production     | `true` serves Swagger UI at `/docs`                                                                       |
| `VITE_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `CLERK_CSP_HOSTS` | empty                 | Optional Clerk sign-in (D25); built-in accounts work without it                                           |
| `MAX_*`, `*_RATE_PER_MIN`                                           | see `.env.example`    | Room, document, connection and request limits                                                             |
| `EXECUTION_TIMEOUT_MS`, `COMPILE_TIMEOUT_MS`                        | 10 s, 15 s            | Wall-clock limits per run and per compile                                                                 |
| `EXECUTION_MEMORY_MB`, `COMPILE_MEMORY_MB`, `EXECUTION_CPUS`        | 256, 512, 0.5         | Per-container limits                                                                                      |
| `WORKER_CONCURRENCY`                                                | 2                     | Runs at the same time per worker; each uses up to one memory limit and `EXECUTION_CPUS`                   |
| `SANDBOX_RUNTIME`                                                   | `runc`                | `runsc` runs programs under gVisor (below)                                                                |
| `SANDBOX_IMAGE_TAG`                                                 | `1.1.0`               | Runtime image tag; Compose builds them, `npm run runtimes:build` builds them for a worker outside Compose |

## gVisor (recommended for public sites)

Install `runsc` on the host and register it with Docker (see gvisor.dev), then set `SANDBOX_RUNTIME=runsc`. Every program then runs on gVisor's user-space kernel instead of directly on the host kernel. Runs start more slowly; check the sandbox suite (`npm run test:sandbox`) on the host afterwards.

## Demo accounts

The migrate service seeds `ada`, `grace` and `alan` (password `SEED_DEMO_PASSWORD`, by default `synclab-demo-2026`) and sample rooms so a fresh install has something to look at. It runs on every start and recreates any demo account that is missing, so on a shared or public install:

1. Set `SEED_DEMO_DATA=false` in `.env` before going public.
2. Delete the demo accounts (sign in as each, Settings → Account → Delete account), or remove them from the database.

If you keep them, at least set your own `SEED_DEMO_PASSWORD` before the first start (it only applies to accounts the seed creates).

## Upgrading

```sh
git pull
docker compose up -d --build
```

The migrate service applies new database migrations before the server starts. Rooms keep their documents across upgrades; documents from older versions are migrated when they are first opened (for example, rooms from before projects get a file tree, D38). The worker finishes running jobs before it stops (`stop_grace_period: 70s`).

## Backups

Everything durable is in Postgres: accounts, rooms, memberships and every room's document (code, files, whiteboard). Redis holds only short-lived state (tickets, rate limits, the run queue and recent run history, which expire), and losing it loses nothing permanent.

```sh
# back up
docker compose exec -T postgres pg_dump -U synclab -d synclab -Fc > synclab-$(date +%F).dump
# restore into a fresh stack (stop the server and worker first)
docker compose exec -T postgres pg_restore -U synclab -d synclab --clean --if-exists < synclab-2026-11-25.dump
```

## Operations

- **Health:** `GET /health` (the process is up) and `GET /ready` (Postgres and Redis respond) through Caddy.
- **Logs:** every service logs JSON to stdout (`docker compose logs -f server worker`). Requests carry an id; authorization headers and cookies are redacted.
- **Metrics:** Prometheus text format at `server:4000/metrics` and `worker:9465/metrics` on the internal network (not routed by Caddy). Point a Prometheus in the same Compose network at them. What they measure is listed in `docs/ARCHITECTURE.md`.
- **Scaling:** the server is stateless apart from the rooms it holds in memory; several server instances share Redis for tickets, room events and the control bus (D29), but a room's live document is served by one instance, so route a room's sockets to one instance (sticky by room). Add workers for more runs at once; each needs access to a Docker socket proxy.
- **Sandbox clean-up:** the worker removes every container it starts, and a reaper removes `synclab=sandbox` containers older than the longest possible job.

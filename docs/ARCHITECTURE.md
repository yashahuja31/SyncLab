# Architecture

SyncLab is a self-hosted, room-based workspace: a shared code editor (Monaco bound to a Yjs CRDT), a shared vector whiteboard, and a sandboxed runner for ten languages (Python, JavaScript, TypeScript, Java, C++, C, C#, Go, Rust and PHP). The core app can run locally without third-party services. The first Docker build needs access to the image registries; optional Clerk sign-in and public HTTPS certificates also use external services.

## System overview

```mermaid
flowchart LR
  subgraph Browser
    UI[React app: Monaco editor, whiteboard canvas, console]
    YD[Local Yjs document]
  end
  Proxy[Caddy: TLS and WebSocket upgrade]
  subgraph App[App server - Fastify]
    REST[REST API and auth]
    SYNC[Yjs sync WS and room events WS]
  end
  PG[(PostgreSQL: users, rooms, members, refresh tokens, Yjs updates and snapshots)]
  RD[(Redis: BullMQ queue, job results, rate limits, WS tickets)]
  W[Worker]
  DP[docker-socket-proxy]
  SB[Ephemeral sandbox containers]
  UI --> Proxy
  YD <--> Proxy
  Proxy --> REST
  Proxy --> SYNC
  REST --> PG
  SYNC --> PG
  REST --> RD
  RD --> W
  W --> DP
  DP --> SB
  W --> RD
  RD --> SYNC
```

| Component      | Technology                                 | Responsibility                                                                                                                                                                                                  |
| -------------- | ------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `proxy`        | Caddy 2                                    | Entry point (plain HTTP locally, automatic HTTPS with `Caddyfile.tls` for a public domain), WebSocket upgrade, routing `/api`, `/ws`, `/events`, `/health`, `/ready` to the server and everything else to `web` |
| `web`          | Vite + React, served by unprivileged nginx | Static SPA with strict CSP; all fonts and Monaco workers self-hosted                                                                                                                                            |
| `server`       | Node.js 24, Fastify 5, Prisma 7, `ws`, Yjs | REST API, authentication, authorization, Yjs sync, room events, execution enqueueing                                                                                                                            |
| `migrate`      | Same image as `server`                     | One-shot: `prisma migrate deploy` then the idempotent seed                                                                                                                                                      |
| `worker`       | Node.js 24, BullMQ, dockerode              | Consumes the `execution` queue and runs each job in fresh sandbox containers                                                                                                                                    |
| `docker-proxy` | tecnativa/docker-socket-proxy              | The only holder of the Docker socket; exposes a minimal API subset on an internal network                                                                                                                       |
| `postgres`     | PostgreSQL 17                              | Durable state                                                                                                                                                                                                   |
| `redis`        | Redis 8 (AOF on)                           | Queue, job results, rate limits, single-use WebSocket tickets, pub/sub fan-out                                                                                                                                  |

Networks: `edge` (proxy, web, server), `backend` (server, migrate, worker, postgres, redis) and `docker` (worker, docker-proxy; marked `internal`, so it has no route to the internet). Postgres and Redis are never published on the host in the default compose file. `docker-compose.dev.yml` publishes them on localhost for development.

## Monorepo layout

```
apps/
  server/    Fastify API + sync server (Prisma schema in apps/server/prisma)
  worker/    BullMQ consumer and Docker sandbox driver
  web/       React SPA
packages/
  shared/    Types, zod schemas, constants and the whiteboard shape schema used by all three apps
infra/       Caddy configurations for local HTTP and public HTTPS
runtimes/    Eight sandbox images used by the ten supported languages
scripts/     Cross-platform Node/TypeScript scripts (screenshots, benchmark, image builds)
docs/        This documentation
```

For prerequisites and copy-paste local setup commands, see the [README](../README.md#run-locally-from-source). For the full Compose install, see [Deployment](DEPLOYMENT.md).

`@synclab/shared` exposes a `development` export condition that points at its TypeScript source. The dev servers (`tsx --conditions=development`, Vite), Vitest and `tsc` use it, so no build step is needed during development. Production images build `shared` to `dist` first.

## Data model

```mermaid
erDiagram
  users ||--o| user_preferences : has
  users ||--o{ rooms : owns
  users ||--o{ room_members : "is member"
  rooms ||--o{ room_members : has
  users ||--o{ refresh_tokens : holds
  rooms ||--o{ yjs_updates : stores
  rooms ||--o| yjs_snapshots : compacts
```

- `users(id, username, email, password_hash, display_name, avatar_color, failed_logins, locked_until, created_at)`: argon2id hashes only.
- `rooms(id, name, owner_id, invite_code, created_at, updated_at, last_activity_at)`.
- `room_members(room_id, user_id, role, joined_at)` with role in `owner | editor | viewer`.
- `refresh_tokens`: SHA-256 hashes of rotating refresh tokens, grouped into families for reuse detection.
- `yjs_updates` / `yjs_snapshots`: incremental Yjs updates and compacted state (see Persistence).
- `user_preferences`: theme, accent and editor settings.
- Execution jobs live only in Redis through BullMQ (queue `execution`), retained for `EXECUTION_RETENTION_SEC`.

### Yjs document per room

| Name       | Type                  | Contents                                                                              |
| ---------- | --------------------- | ------------------------------------------------------------------------------------- |
| `monaco`   | `Y.Text`              | Text of the project file with id `main` (the original single file, D38)               |
| `files`    | `Y.Map<entry>`        | Project tree: `{ kind: file or folder, name, parentId }` keyed by entry id (D38)      |
| `contents` | `Y.Map<Y.Text>`       | Text of every other project file, keyed by file id                                    |
| `shapes`   | `Y.Map<shape>`        | Whiteboard shapes keyed by `shp_xxxx` id, validated against the shared schema on read |
| `zorder`   | `Y.Array<string>`     | Shape ids from back to front                                                          |
| `meta`     | `Y.Map`               | `language` chosen at creation, `project` once the tree exists                         |
| awareness  | y-protocols awareness | name, color, open file, editor cursor/selection, whiteboard pointer                   |

## Request and connection flows

### WebSocket authorization (tickets)

The JWT never appears in a URL. The browser exchanges its access token for a single-use ticket and connects with that.

```mermaid
sequenceDiagram
  participant B as Browser
  participant API as REST API
  participant R as Redis
  participant WS as Sync / events socket
  B->>API: POST /api/rooms/:id/ws-ticket (Bearer access token)
  API->>API: verify JWT, check membership
  API->>R: SET ticket -> {userId, roomId, role} EX 30
  API-->>B: { ticket }
  B->>WS: GET /ws/:roomId?ticket=... (Upgrade)
  WS->>R: GETDEL ticket (single use)
  WS->>WS: re-check membership and role in Postgres
  WS-->>B: 101 Switching Protocols (or close 4401 / 4403)
```

### Code execution

```mermaid
sequenceDiagram
  participant U as Browser (editor/owner)
  participant API as REST API
  participant R as Redis/BullMQ
  participant W as Worker
  participant D as Docker via proxy
  participant E as Room events channel
  U->>API: POST /api/rooms/:id/execute (language, entry, source, files, stdin)
  API->>API: validate token, membership, role, language, size, rate limits
  API->>R: enqueue job
  API-->>U: 202 {jobId}
  R->>W: deliver job
  W->>D: create container with limits, run, collect output
  D-->>W: stdout, stderr, exit status
  W->>R: store result
  R-->>API: completed event
  API->>E: broadcast result to all room members
  E-->>U: result appears in every member's console
```

How it is built (Phase 7):

- **Admission** (`apps/server/src/modules/executions/executions.service.ts`). After role and size checks, one Lua script in Redis admits the job: at most one unfinished run per user (409) and `MAX_QUEUED_JOBS_PER_ROOM` per room (429), with TTLs so a lost release cannot block anyone for long (D34). The job is added to the BullMQ queue `execution` with the job id as its key, retained for `EXECUTION_RETENTION_SEC`, and pushed to the room as `queued`.
- **Progress and results**. Every API instance listens to BullMQ `QueueEvents`. `active` becomes a `running` event; `completed` and `failed` become the final event and release the admission slot. Each instance pushes to the `/events` connections it holds, so members on different instances all receive it. History (`GET /api/rooms/:id/executions`) reads the jobs listed in a capped per-room Redis list; job data itself lives only in BullMQ.
- **Worker** (`apps/worker`). A BullMQ `Worker` with `lockDuration` longer than the longest job and `maxStalledCount: 0`, so a job whose worker died is failed, never run twice (D35). It talks to Docker only through `docker-socket-proxy` (`DOCKER_HOST=tcp://docker-proxy:2375`, containers and images API only). An orphan reaper removes `synclab=sandbox` containers older than the longest job, at start-up and every `REAPER_INTERVAL_MS`.
- **Sandbox** (`apps/worker/src/sandbox`). One fresh container per step from a pinned runtime image (`runtimes/`, D37): no network, read-only root, all capabilities dropped, `no-new-privileges`, user 65534, memory without swap, 0.5 CPU, 64 processes, `nofile` 256, a size-limited tmpfs `/tmp` mounted with `exec`, and no container logs. The source and stdin arrive as a tar archive on stdin and are unpacked by the image's runner (D32). C++ is compiled in a separate container with its own limits and the binary is passed to a second container (D33). The worker enforces the wall-clock timeout and the output cap itself and always removes the container.
- **Outcomes** (`outcome.ts`, D36): success, compile error, runtime error, time limit, memory limit, output limit, rejected, plus internal error for platform failures.
- **Console** (`apps/web/src/room/console`). The Run button and Cmd/Ctrl+Enter post the entry file (the open file, or the last program that was open), the rest of the project and the console's stdin; the worker unpacks the project into `/tmp/job/src` so imports and includes work (D38). Results arrive on the event channel (`RoomConnection.onEvent`) and are merged into the cached history, so every member sees each run as it is queued, starts and finishes.

## Real-time sync server

Code lives in `apps/server/src/modules/sync/`.

| File                    | Role                                                                                                                                                                                                                                              |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tickets.ts`            | Single-use tickets in Redis (`SET … EX ttl`, redeemed with `GETDEL`) bound to user, room and role                                                                                                                                                 |
| `sync-server.ts`        | Handles HTTP upgrades for `/ws/:roomId` and `/events/:roomId`: ticket and membership checks, per-user connection limit, message size and rate limits, 30 s ping/pong heartbeat, reactions to control-bus events, idle eviction, graceful shutdown |
| `shared-room.ts`        | One in-memory `Y.Doc` and awareness per room shared by all its connections; implements the y-protocols sync and awareness messages                                                                                                                |
| `awareness-identity.ts` | Rewrites the `user` field of every awareness state with the server-verified identity                                                                                                                                                              |
| `persistence.ts`        | Postgres persistence: buffered update append, compaction, loading                                                                                                                                                                                 |
| `events-hub.ts`         | JSON fan-out of room events (`hello`, `member-*`, `room-renamed`, `room-deleted`; execution results from Phase 7)                                                                                                                                 |

### Connection lifecycle

1. The upgrade always completes (browsers cannot read HTTP status codes from a failed upgrade). Messages received before authorization finishes are buffered.
2. The ticket is redeemed (`GETDEL`). Missing, unknown, expired or reused tickets close with **4401**. A ticket for another room, or a user who is no longer a member, closes with **4403**. A deleted room closes with **4404**.
3. A user over `MAX_CONNECTIONS_PER_USER` is closed with **4429**. A message larger than `MAX_YJS_UPDATE_BYTES` closes with **4413**. More than `WS_MAX_MESSAGES_PER_SEC` (burst 2×) closes with **4429**.
4. On `/ws` the server sends sync step 1 and the current awareness states. The y-websocket client replies with step 2 and its own step 1, and edits then flow as `update` messages.

### Server-side authorization

- **Viewers:** `shared-room.ts` drops sync step 2 and update messages from connections whose current role cannot write, before they reach the document. Step 1 (a state request) is still answered so viewers receive the document. Hand-crafted messages from a raw socket are dropped too (tested).
- **Role changes:** the REST layer publishes `member-updated` on the Redis control bus. Every instance updates the role on the user's live connections immediately, so a demoted editor's next write is dropped and a promoted viewer's next write is applied. An event goes to the room's events channel so the UI can react.
- **Removal and deletion:** `member-removed` closes that user's sync and events sockets with **4403**. `room-deleted` closes all of the room's sockets with **4404** and discards the in-memory document.
- **Presence:** awareness states are re-stamped with `{ id, name, color }` from the database, so nobody can appear as another user.
- **Shape limit:** when a transaction pushes `shapes` past `MAX_SHAPES_PER_ROOM`, the server, as an authoritative writer, deletes the shapes that transaction added (and their `zorder` entries). Clients converge on the trimmed state.

## Web client: workspace and whiteboard

Code lives in `apps/web/src/room/`.

| File                            | Role                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `room-connection.ts`            | One per open room. Owns the `Y.Doc`, the y-websocket provider (its built-in reconnect is disabled) and the `/events` socket. Every connect and reconnect fetches a fresh single-use ticket, with exponential backoff from 0.5 s to 15 s. Close codes map to states: 4403 means removed, 4404 means room deleted. It follows online/offline events, and "Retry now" skips the backoff. |
| `editor/CodeEditor.tsx`         | Monaco (lazy chunk, workers bundled by Vite) bound to `Y.Text` through y-monaco. Uses the `synclab-light`/`synclab-dark` themes built from tokens and the user's editor preferences, and is read-only for viewers.                                                                                                                                                                    |
| `files/project.ts`              | The project tree (D38): reads and validates `files`, builds paths, and creates, renames, moves and deletes entries with clear errors for clashing or invalid names. `useProject` re-reads only when the tree changes, not on every keystroke.                                                                                                                                         |
| `files/FileExplorer.tsx`        | The file panel: tree with folders first, new file and folder, rename (F2), delete with confirmation (Delete), drag and drop to move or to upload from the computer, upload files or a folder, download the project as a ZIP, and dots for who has each file open. Read-only for viewers.                                                                                              |
| `editor/presence-styles.ts`     | Generates CSS for remote carets and selections (presence color plus a name flag). Names are escaped for CSS strings.                                                                                                                                                                                                                                                                  |
| `whiteboard/model.ts`           | Shape operations on `shapes` (Y.Map) and `zorder` (Y.Array). Every local write uses one origin, so the per-user `Y.UndoManager` never undoes someone else's change. Reads validate each shape against the shared schema and skip invalid or unknown entries.                                                                                                                          |
| `whiteboard/geometry.ts`        | Bounds, hit testing (topmost shape wins; outline vs. filled), resize handles, zoom anchored at the pointer, path simplification.                                                                                                                                                                                                                                                      |
| `whiteboard/render.ts`          | Canvas renderer (device-pixel-ratio aware, dot grid, selection, marquee, remote pointers) and SVG export, both resolving palette names to the current theme.                                                                                                                                                                                                                          |
| `whiteboard/WhiteboardPane.tsx` | Pointer and keyboard interaction. Interaction state lives in refs and repaints with `requestAnimationFrame` on document, awareness or pointer changes, so React does not re-render while drawing.                                                                                                                                                                                     |

Whiteboard data model (`packages/shared/src/shapes.ts`): each shape has `id` (`shp_…`), `type`, `stroke` (palette name), `strokeWidth` and `author`. Rectangles and ellipses add `x, y, w, h, fill`; lines add `x1, y1, x2, y2, arrow`; text adds `x, y, text, fontSize`; paths add `points`. A shape is replaced as a whole when it changes, so concurrent edits to the same shape resolve last-writer-wins (D28), while different shapes never conflict. The pointer position is shared through awareness (`pointer`), throttled to 25 Hz.

## Persistence of Yjs documents

```mermaid
flowchart LR
  U[Client update] --> D[In-memory Y.Doc]
  D -->|buffer, flush every 250 ms| UP[(yjs_updates: one merged row per flush)]
  D -->|every YJS_COMPACT_EVERY_UPDATES, after YJS_COMPACT_DEBOUNCE_MS idle, on eviction, on shutdown| SN[(yjs_snapshots)]
  SN -.->|same transaction deletes covered rows| UP
  L[First connection] -->|snapshot + updates after lastUpdateId| D
```

- **Append:** each document update is broadcast to the other connections and buffered. Within 250 ms the buffer is merged (`Y.mergeUpdates`) and inserted as a single `yjs_updates` row, and `rooms.last_activity_at` is bumped.
- **Compaction:** in one transaction, write `Y.encodeStateAsUpdate(doc)` to `yjs_snapshots` with `last_update_id` = the newest update row, then delete rows up to that id. Yjs updates are idempotent, so a row written after the snapshot was taken is harmless on replay.
- **Load:** apply the snapshot, then the rows with `id > last_update_id`, in order.
- **Eviction:** when the last connection to a room closes and nobody reconnects within `YJS_IDLE_EVICT_MS`, the document is compacted and dropped from memory. Yjs GC stays on.
- **Restart:** graceful shutdown closes sockets with **4503** and compacts every loaded document. Even after a crash, at most the last 250 ms of edits held in the buffer can be lost; reconnecting clients re-sync their state vectors and send whatever the server is missing.

## Operations

- `GET /health`: liveness. Never touches dependencies.
- `GET /ready`: readiness. Checks Postgres and Redis with a 2 s timeout each, and returns 503 while shutting down.
- Logs: pino JSON with a request id. An incoming `x-request-id` is honoured if well formed and echoed back in the response.
- Graceful shutdown on SIGTERM/SIGINT: mark not ready, stop accepting requests, close sockets, disconnect from Postgres and Redis, force exit after 10 s.
- Metrics (Prometheus text format):
  - API: `GET /metrics` on the server port. Caddy does not route it, so only the internal network can scrape it. Requests and latency by method and route pattern, WebSocket connections by channel, room documents in memory, queued and refused runs, finished runs seen by the instance, and the Node process metrics (`synclab_server_*`).
  - Worker: `GET /metrics` on `METRICS_PORT` (9465, `0` disables it), inside the backend network. Runs by language and outcome, program run time, infrastructure failures, active jobs, reaped containers, and the process metrics (`synclab_worker_*`).
- Worker shutdown: on SIGTERM the worker stops taking jobs and waits for running ones to finish (up to the longest possible job), then exits. A job cut short by a hard kill is failed as stalled (D35), and its container is removed by the reaper on the next start.

## Coding assistant preview

The room assistant is a stateless REST integration in the server. The browser sends the active path, up to 160 KB of project file text, a prompt, an agent mode, and a connection id. The server checks room membership and connection grants, decrypts the provider key in memory, calls the fixed OpenAI, Anthropic or Gemini endpoint, and returns text. It does not expose provider keys to the browser, persist chat history, execute model tools, or let the model directly edit Yjs documents. A user may explicitly apply a Fix-mode code block to the exact file path used for that answer; the browser confirms replacement and checks whether the file has changed since generation.

`assistant_connections` stores a user's provider, model, label and AES-256-GCM ciphertext. `AI_CREDENTIALS_KEY` supplies the separate 32-byte encryption key and must be backed up with the database. `assistant_connection_grants` scopes use to one room, either all current/future members or selected member ids. Membership is checked again for every list, share and chat request; selected grants are removed when a user leaves or is removed, and that user's owned room shares are revoked as well. The share owner remains responsible for provider usage and billing.

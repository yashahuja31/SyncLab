# API

SyncLab has a REST API under `/api`, a Yjs sync WebSocket per room (`/ws/:roomId`) and a room events WebSocket (`/events/:roomId`). Request and response bodies are defined once, as zod schemas in `packages/shared/src/schemas`, and validated on the server. With `API_DOCS=true` (the default outside production) the server also serves the OpenAPI document at `/docs/json` and Swagger UI at `/docs`. `postman/synclab.postman_collection.json` exercises every endpoint.

## Conventions

- **Authentication:** `Authorization: Bearer <access token>`. Access tokens are JWTs valid for `ACCESS_TOKEN_TTL_SEC` (15 minutes). The browser keeps them in memory only.
- **Sessions:** sign-in sets an `httpOnly`, `SameSite=Strict` refresh cookie scoped to `/api/auth`, and a CSRF cookie. `POST /api/auth/refresh` needs both cookies plus the `x-csrf-token` header (double submit). Refresh tokens rotate on every use; reusing an old one revokes the whole session family.
- **Errors:** every error has the shape `{ "error": { "code": "snake_case", "message": "A sentence for people", "details"?: … } }`. Validation errors use `validation_failed` with the failing fields in `details`.
- **Rate limits:** sign-in and sign-up `AUTH_RATE_PER_MIN` per IP, refresh `REFRESH_RATE_PER_MIN` per IP, runs `EXECUTE_RATE_PER_MIN` per user, plus a global limit of `REST_RATE_PER_MIN` (300) requests per minute per IP. A limited request gets 429 with `retry-after`.
- **Request ids:** each response carries `x-request-id`; a well-formed incoming one is kept.

## REST endpoints

| Method and path                                                  | Who                      | What                                                                        |
| ---------------------------------------------------------------- | ------------------------ | --------------------------------------------------------------------------- |
| `POST /api/auth/register`                                        | anyone                   | Create an account and start a session                                       |
| `POST /api/auth/login`                                           | anyone                   | Sign in with username or email and password                                 |
| `POST /api/auth/refresh`                                         | cookie + CSRF            | Rotate the refresh token and get a new access token                         |
| `POST /api/auth/logout`                                          | cookie                   | Revoke the session family and clear the cookies                             |
| `GET /api/me`, `PATCH /api/me`                                   | signed in                | Read or update my profile (display name, avatar color)                      |
| `DELETE /api/me`                                                 | signed in                | Delete my account; body `{ password?, ownedRooms: "transfer" or "delete" }` |
| `POST /api/me/password`                                          | signed in                | Change password; other sessions are signed out                              |
| `GET /api/me/preferences`, `PATCH …`                             | signed in                | Theme, accent and editor settings                                           |
| `POST /api/me/assistant-connections`                             | signed in                | Save a private encrypted provider API key and model connection              |
| `DELETE /api/me/assistant-connections/:connectionId`             | connection owner         | Delete a connection and revoke its room grants                              |
| `GET /api/rooms`, `POST /api/rooms`                              | signed in                | My rooms; create a room `{ name, language }` with a starter project         |
| `GET /api/rooms/:id`                                             | member                   | Room details (the invite code only for owners)                              |
| `PATCH /api/rooms/:id`, `DELETE /api/rooms/:id`                  | owner                    | Rename, delete                                                              |
| `GET /api/invites/:code`                                         | signed in                | Preview the room behind an invite code                                      |
| `POST /api/rooms/:id/join`                                       | signed in                | Join with `{ inviteCode }`                                                  |
| `POST /api/rooms/:id/leave`                                      | member                   | Leave the room                                                              |
| `GET /api/rooms/:id/members`                                     | member                   | Members and roles                                                           |
| `PATCH /api/rooms/:id/members/:userId`                           | owner                    | Change a role (`editor` or `viewer`); live connections switch immediately   |
| `DELETE /api/rooms/:id/members/:userId`                          | owner                    | Remove a member; their live connections close with 4403                     |
| `POST /api/rooms/:id/invite/regenerate`                          | owner                    | New invite code; the old one stops working                                  |
| `DELETE /api/rooms/:id/invite`                                   | owner                    | Turn invites off                                                            |
| `GET /api/rooms/:id/assistant/connections`                       | member                   | List personal connections and connections shared with this member           |
| `PUT /api/rooms/:id/assistant/connections/:connectionId/sharing` | connection owner in room | Set private, whole-room, or selected-member access                          |
| `POST /api/rooms/:id/assistant/chat`                             | member with access       | Send a prompt and project context to the selected provider                  |

Assistant keys are encrypted at rest with AES-256-GCM using `AI_CREDENTIALS_KEY`. The API never returns the key after creation. Sharing grants permission to invoke the owner's connection; it does not reveal the key. Chat requests send up to 160 KB of project text to OpenAI, Anthropic, or Google Gemini, depending on the selected connection. Responses are suggestions only; the assistant does not execute commands. The Fix mode may return a full-file code block which the browser can apply after a confirmation step.
| `POST /api/rooms/:id/ws-ticket` | member | A single-use, 30-second ticket for the room's WebSockets |
| `POST /api/rooms/:id/execute` | editor or owner | Run code (below); 202 `{ jobId }` |
| `GET /api/rooms/:id/executions` | member | Recent runs, newest first |
| `GET /api/executions/:jobId` | member of its room | One run |
| `GET /health`, `GET /ready` | anyone | Liveness; readiness (Postgres and Redis respond) |

Rooms answer 404 when they do not exist and 403 when the caller is not a member; a run in a room the caller cannot see answers 404.

## Running code

`POST /api/rooms/:id/execute`:

```json
{
  "language": "python",
  "entry": "app/main.py",
  "source": "from lib.util import twice\nprint(twice(int(input())))",
  "files": [{ "path": "lib/util.py", "content": "def twice(x):\n    return 2 * x\n" }],
  "stdin": "21"
}
```

- `language` is one of `python`, `javascript`, `typescript`, `java`, `cpp`, `c`, `csharp`, `go`, `rust`, `php`.
- `source` is the file that runs. `entry` is its path in the project (by default `main.py`, `main.js`, `main.ts`, `Main.java`, `main.cpp`, `main.c`, `Program.cs`, `main.go`, `main.rs` or `main.php`) and must have the language's extension.
- `files` are the rest of the project, written next to it so imports, includes and data files work. Paths are plain names (letters, digits, `.`, `_`, `-`, starting with a letter, digit or underscore) joined by `/`, at most 9 levels and 180 characters; no two may clash. At most 200 files.
- The whole project is limited to `MAX_SOURCE_BYTES` (256 KB) and stdin to `MAX_STDIN_BYTES` (16 KB).
- A user has at most one unfinished run (409 `run_in_progress`), and a room at most `MAX_QUEUED_JOBS_PER_ROOM` waiting runs (429 `room_queue_full`).

A run (`GET /api/executions/:jobId`, history entries and `execution` events) looks like:

```json
{
  "jobId": "…",
  "roomId": "…",
  "language": "python",
  "entry": "app/main.py",
  "status": "success",
  "ranBy": { "id": "…", "displayName": "Ada Lovelace", "avatarColor": 2 },
  "exitCode": 0,
  "stdout": "42\n",
  "stderr": "",
  "truncated": false,
  "durationMs": 31,
  "message": null,
  "createdAt": "2026-11-25T10:00:00.000Z",
  "finishedAt": "2026-11-25T10:00:01.200Z"
}
```

`status` is `queued` or `running`, then one of `success`, `compile_error`, `runtime_error`, `time_limit`, `memory_limit`, `output_limit`, `rejected` or `internal_error`. Source code and stdin are never echoed back.

## WebSockets

Both sockets need a ticket from `POST /api/rooms/:id/ws-ticket`, passed as `?ticket=…`. A ticket works once, for 30 seconds, for that user, room and role; tokens never appear in URLs.

### `/ws/:roomId`: the shared document

The standard y-websocket protocol (sync and awareness messages from `y-protocols`). The room's Yjs document holds:

| Name       | Type            | Contents                                                                                     |
| ---------- | --------------- | -------------------------------------------------------------------------------------------- |
| `files`    | `Y.Map`         | Project tree: entry id → `{ kind: "file" or "folder", name, parentId }` (`null` is the root) |
| `contents` | `Y.Map<Y.Text>` | Text of each file, keyed by file id                                                          |
| `monaco`   | `Y.Text`        | Text of the file with id `main` (kept for rooms created before projects)                     |
| `drafts`   | `Y.Map<string>` | `<file id>:<language>` → the file's code in a language it was switched away from             |
| `shapes`   | `Y.Map`         | Whiteboard shapes keyed by `shp_…` id (schema in `packages/shared/src/shapes.ts`)            |
| `zorder`   | `Y.Array`       | Shape ids, back to front                                                                     |
| `meta`     | `Y.Map`         | `language` chosen at creation; `project` once the tree exists                                |

Awareness carries `user` (replaced by the server with the verified identity), `file` (the open file id), the editor selection and the whiteboard pointer. The server drops document writes from viewers, caps shapes and files per room, and removes file text or drafts that have no file.

### `/events/:roomId`: room events

JSON messages from the server (schema `RoomEventSchema` in `packages/shared/src/events.ts`): `hello` (on connect, with the caller's role), `member-joined`, `member-updated` (role change), `member-removed`, `room-renamed`, `room-deleted` and `execution` (a run was queued, started or finished, with the run object above).

### Close codes

| Code | Meaning                                     |
| ---- | ------------------------------------------- |
| 4401 | Missing, used or expired ticket             |
| 4403 | Not a member, or removed from the room      |
| 4404 | The room was deleted                        |
| 4413 | Message larger than `MAX_YJS_UPDATE_BYTES`  |
| 4429 | Too many connections or messages per second |
| 4503 | The server is shutting down; reconnect      |

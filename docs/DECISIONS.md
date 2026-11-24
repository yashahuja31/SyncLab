# Decision log

Each entry records a choice that was not dictated by the specification, or a deviation from it, with the reason.

## D1. Separate git repository

The project directory sat inside an unrelated parent repository. SyncLab was initialised as its own repository so its history stays independent.

## D2. TypeScript 6.0, not 7.0

`typescript@latest` is 7.0 (the native port), but `typescript-eslint` 8.x supports TypeScript `<6.1`. TypeScript 6.0.3 is used so type-aware linting works.

## D3. Prisma 7.10 (stable), not 8.0 RC

The `latest` dist-tag of the `prisma` CLI pointed at `8.0.0-rc.35` while `@prisma/client` latest is 7.10.1. The stable 7.10.1 pair is used, with the `prisma-client` generator and the `@prisma/adapter-pg` driver adapter as Prisma 7 requires.

## D4. Own Yjs sync server on `y-protocols`

`y-websocket` v3 no longer ships a server, and the official `@y/websocket-server` depends on a Yjs 14 prerelease. The server implements the sync and awareness protocols directly on `y-protocols` 1.0.7 and `yjs` 13.6. This is also where viewer write enforcement happens: update messages from viewer connections are dropped before they reach the document.

## D5. Dependency security overrides

`npm audit` reported advisories in `dompurify` (pulled in by `monaco-editor`) and `effect` (pulled in by Prisma's config loader). Root `overrides` pin patched versions (`dompurify ^3.5.0`, `effect ^3.22.5`) instead of downgrading Monaco or Prisma.

## D6. npm `allowScripts`

npm 11 gates install scripts. Only the scripts the build needs are allowed: Prisma engines, argon2, esbuild and msgpackr-extract. `ssh2`, `cpu-features` and `protobufjs` are denied because their scripts only build optional native accelerators.

## D7. Typecheck vs build tsconfigs instead of project references

Each package has `tsconfig.json` (typecheck and lint, tests included, `customConditions: ["development"]` so `@synclab/shared` resolves to source) and `tsconfig.build.json` (emit to `dist`, tests excluded, default conditions). Type-aware ESLint can see test files, and no pre-build is needed for typechecking.

## D8. Caddy as the reverse proxy, nginx for static files

Caddy gives automatic TLS (its local CA for `localhost`, or Let's Encrypt for a real domain) and proxies WebSocket upgrades with no extra configuration. The SPA is served by `nginx-unprivileged`, which sets the CSP and caching headers.

## D9. Default host ports: 8088 (Docker stack) and 3000 (dev server)

Ports 80/443 need privileges on some hosts, and 8080 and 5173 were already in use on the development machine. The Docker stack is served on `HTTP_PORT` (default 8088) and the Vite dev server on 3000. Postgres and Redis are not published by default. `docker-compose.dev.yml` publishes them on 55432/56379 for local development.

## D10. Migrations and seed in a one-shot `migrate` service

`server` waits for `migrate` to finish successfully, so schema changes are applied before the API starts. The Prisma CLI is a runtime dependency of the server image for this reason.

## D11. Members list visible to every member

The API table lists member listing as owner-only. Every member can read it because the workspace shows presence and roles to all participants. Changing roles and removing members stay owner-only.

## D12. Invite joins default to the editor role

New members joining by invite become editors (pair programming and hackathons are the main use). `DEFAULT_JOIN_ROLE=viewer` suits classrooms. Owners can change roles at any time. `GET /api/invites/:code` was added so a `/join/:code` link can resolve the room before `POST /api/rooms/:id/join`.

## D13. Refresh reuse grace window

Two tabs refreshing at the same moment would otherwise look like token theft and sign the user out. A rotated token presented again within 10 s gets a fresh token in the same family. Reuse after the window revokes the whole family.

## D14. Integration tests use a separate database

Integration tests run against `<DATABASE_URL db>_test` and Redis logical database 15. Global setup creates and migrates that database, so tests never touch development data.

## D15. Account lockout is per account and temporary

After `LOGIN_MAX_FAILURES` failures the account is locked for `LOGIN_LOCKOUT_SEC` (default 15 min). This is combined with a per-IP rate limit on the auth endpoints. The residual risk (an attacker can temporarily lock a known account) is accepted and noted in SECURITY.md.

## D16. Plain HTTP locally, HTTPS for public deployments

Caddy's local CA made browsers show a "connection not private" warning on https://localhost. The default `infra/caddy/Caddyfile` therefore serves plain HTTP on http://localhost:8088. Setting `CADDY_FILE=./infra/caddy/Caddyfile.tls` with `SITE_ADDRESS` and `CADDY_TLS` enables automatic HTTPS (Let's Encrypt) for a real domain, with HSTS. Refresh cookies stay `Secure`: Chrome, Edge and Firefox treat http://localhost as a secure context, and any non-localhost deployment must use the TLS configuration.

## D17. Yjs documents persisted in Postgres (deviation from the report)

The original report kept documents in server memory. SyncLab stores incremental updates in `yjs_updates` and compacted state in `yjs_snapshots` (see ARCHITECTURE.md, "Persistence of Yjs documents"), so rooms survive restarts and idle documents can be evicted from memory.

## D18. Authorization failures complete the upgrade, then close with 44xx

A browser `WebSocket` cannot see the HTTP status of a rejected upgrade; it only gets close code 1006. The server therefore completes every upgrade on a valid path, authorizes it, and closes with 4401, 4403, 4404, 4413 or 4429 as appropriate. Messages that arrive during authorization are buffered, not dropped.

## D19. Presence identity is enforced server-side

Awareness states are client-written in y-protocols. The server rewrites the `user` field of each state to the verified `{ id, name, color }` before applying and broadcasting it, so a modified client cannot impersonate another member. Cursor and selection data pass through unchanged.

## D20. Shape limit enforced by server-side deletion

Rejecting a Yjs update after it has been applied is not possible without diverging clients. When a transaction pushes the shape count over the limit, the server deletes the shapes that transaction added, in its own transaction. Every client converges on the trimmed state.

## D21. Reconnects need a fresh ticket

Tickets are single use, but `y-websocket`'s built-in reconnect reuses the same URL. The web client (Phase 5) handles reconnects itself: on close it fetches a new ticket, updates `provider.params`, and calls `provider.connect()` with exponential backoff. The provider's `url` getter re-reads `params` on every connection attempt. The BroadcastChannel path is disabled (`disableBc`) so every write goes through the server, where roles are enforced.

## D22. Session refresh has its own rate limit

Refresh runs on every page load (the access token lives only in memory). With the 10/min sign-in limit, reloading a few times in a minute signed people out. Refresh is cookie and CSRF protected, not a credential guess, so it uses `REFRESH_RATE_PER_MIN` (default 60). Sign-in and sign-up keep `AUTH_RATE_PER_MIN` (default 10).

## D23. Access token in memory, renewed before expiry

The SPA keeps the access token in memory only (never `localStorage`). On load it restores the session through the refresh cookie, and only when the readable CSRF cookie shows a session exists, so anonymous visitors make no failing requests. It renews the token 60 s before expiry, and concurrent renewals share one request. A failed renewal signs the user out with a "session ended" message on the sign-in page.

## D24. Room route ships before the workspace

`/rooms/:id` exists from Phase 4 so the dashboard, palette and invite flow have a real destination, and so the no-access (403) and room-deleted (404) states are designed and tested early. Phase 5 replaces its body with the collaborative workspace.

## D25. Clerk sign-in is optional, enabled by its keys

The project owner asked for Clerk sign-in. The specification also requires SyncLab to run self-hosted with no external services at runtime. Both hold:

- With `VITE_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY` set, sign-in and sign-up pages render Clerk's components, themed from the design tokens. The API accepts Clerk session tokens (RS256, verified with `@clerk/backend`; networkless when `CLERK_JWT_KEY` is set) next to SyncLab's own HS256 tokens. The algorithm in the JWT header decides which verifier runs.
- The first request from a Clerk user provisions a local account (`users.clerk_id`). It links an existing account only when Clerk reports the email as **verified**. An unverified email that already belongs to someone never links and is not reused (the new account gets a `@clerk.invalid` placeholder). This prevents account takeover through an unverified address.
- Clerk accounts have no SyncLab password (`password_hash` is nullable). Password sign-in for them fails like an unknown user (same timing). Password change returns `password_managed_externally`, and Settings links to Clerk's profile instead. Account deletion needs no password and also deletes the Clerk user (best effort).
- Without the keys nothing loads from Clerk. The built-in accounts, the demo seed and every test work offline. With Clerk on, the demo accounts remain reachable through "Use a SyncLab account" (`/login?local=1`).
- WebSocket tickets, rooms and roles are unchanged: every route sees a local user id whichever provider signed the user in.
- In Docker, the web image needs the publishable key at build time, and `CLERK_CSP_HOSTS` adds Clerk's domains to the nginx CSP. It is empty by default, so the strict CSP is unchanged when Clerk is off.

## D26. Brand: braces and carets

The project owner supplied the final brand (`logos/D-braces-carets`): curly braces around two text carets, blue and orange, for two collaborators in one block of code. `Logo.tsx` reproduces the supplied paths (mark and outlined wordmark). The brace and caret colors are brand tokens (`brand-ink`, `brand-caret-a/b`), so the mark follows light and dark themes. The supplied `app-icon.svg` is the favicon source for `npm run icons`.

## D27. Whiteboard colors are palette names

Shapes store `ink`, `blue`, `red` and similar names instead of hex values. Each client maps them to the current theme (`boardPalette` in the tokens), so a drawing made in light mode stays legible in dark mode, and exports use the exporting user's theme.

## D28. Whole-shape replacement for whiteboard edits

A shape is a plain JSON value in the `shapes` map and is replaced whole on move, resize or restyle. If two people edit the same shape at once, the last write wins for that shape. Changes to different shapes never conflict. This keeps validation simple (one schema per value) and costs little, since simultaneous edits of the same shape are rare and visible to both people. Paint order lives in `zorder`, a Y.Array of ids, so reordering never touches shape data.

## D29. A server accepts connections only after joining the control bus

Role changes, removals and deletions reach other server instances over Redis pub/sub. A new instance waits for its subscription to be active (`RedisControlBus.whenReady`) before listening, so it cannot accept a connection and then miss the event that should close it. The race was found by the control bus integration test.

## D30. Messages are buffered until the room document is loaded

A y-websocket client sends sync step 1 the moment its socket opens. The server buffers incoming messages from the upgrade until the connection's handler is attached, including while an idle room is loaded from Postgres. Previously buffering stopped after authorization, so a message that arrived during the load was lost: the first person to open an idle room never received the document. The fix is covered by an integration test that holds the load open and sends step 1 inside that window. The test fails without the fix.

## D31. The web container renders its config into a tmpfs owned by nginx

The web image runs `nginx-unprivileged` with a read-only root and renders `default.conf` from a template at start-up (for the Clerk CSP hosts). The tmpfs at `/etc/nginx/conf.d` is mounted with `uid=101,gid=101`. A root-owned tmpfs left nginx without a server block, so every page returned 502 through the proxy.

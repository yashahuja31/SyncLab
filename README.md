# SyncLab

A self-hosted collaborative development environment: co-edit code in real time, sketch on a shared whiteboard, and run Python, JavaScript, TypeScript, Java, C++, C, C#, Go, Rust or PHP in isolated sandbox containers, with everyone in the room seeing the output.

> Work in progress. See [docs/PROGRESS.md](docs/PROGRESS.md) for the current phase.

## Quickstart

```sh
cp .env.example .env
docker compose up --build
```

Open http://localhost:8088. For HTTPS on a public domain, set `CADDY_FILE`, `SITE_ADDRESS` and `CADDY_TLS` as described in `.env.example` (a full deployment guide arrives with the release docs).

## What works today

- Accounts: built-in sign-in, or Clerk when its keys are set in `.env` (optional, see `.env.example`).
- Rooms with owner, editor and viewer roles, invite links, and live role changes.
- A shared code editor (Monaco + Yjs) with live cursors, a shared language picker, and offline edits that sync on reconnect.
- A shared whiteboard: shapes, text, pen, undo/redo, zoom, PNG/SVG export.
- Coming next: running code in sandboxed containers (Phase 7).

Demo accounts (seeded): `ada`, `grace` and `alan`, password `synclab-demo-2026`.

## Development

```sh
npm install
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
npm run dev
```

See [CLAUDE.md](CLAUDE.md) for all commands and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design.

## License

MIT

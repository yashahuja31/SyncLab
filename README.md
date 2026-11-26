# SyncLab

A self-hosted collaborative development environment. A room of people edits a project in real time, sketches on a shared whiteboard, and runs Python, JavaScript, TypeScript, Java, C++, C, C#, Go, Rust or PHP in isolated sandbox containers, with everyone seeing the output.

![The SyncLab workspace: a project's files, the shared editor, the console with a run's output, and the whiteboard](docs/screenshots/workspace-desktop-light.png)

## Features

- **Rooms** with owner, editor and viewer roles and invite links. Role changes and removals apply to live connections immediately.
- **A shared project:** files and folders, live cursors with names, offline edits that merge on reconnect, upload of files or whole folders, download as ZIP.
- **Ten languages** with starter templates. In a one-file room, switching language keeps each language's code, like a coding-practice site.
- **A shared whiteboard:** shapes, arrows, text and pen, with per-user undo, zoom, and PNG or SVG export.
- **Sandboxed runs:** every run gets fresh containers with no network, a read-only filesystem and limits on memory, CPU, processes, time and output. The result appears in everyone's console.
- **Self-hosted:** one `docker compose up`, HTTPS through Caddy, no third-party assets, light and dark themes, works on phones.

## Quickstart

```sh
cp .env.example .env    # then set POSTGRES_PASSWORD and JWT_SECRET
docker compose up --build
```

Open http://localhost:8088. Demo accounts `ada`, `grace` and `alan` (password `synclab-demo-2026`) come with sample rooms. Before exposing an install to others, read [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): it covers HTTPS, settings, turning the demo accounts off, gVisor, upgrades and backups.

## Documentation

| Document                                     | Contents                                                               |
| -------------------------------------------- | ---------------------------------------------------------------------- |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)     | Installing, configuring, upgrading, backing up and operating SyncLab   |
| [docs/API.md](docs/API.md)                   | REST endpoints, running code, the WebSocket protocols and close codes  |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it is built: services, data model, sync, execution, persistence    |
| [docs/SECURITY.md](docs/SECURITY.md)         | Threat model, sandbox controls, OWASP mapping, scan results            |
| [docs/TESTING.md](docs/TESTING.md)           | Test suites, how to run them, latest results, benchmark and Lighthouse |
| [docs/DECISIONS.md](docs/DECISIONS.md)       | Design decisions and deviations from the original specification        |
| [docs/DESIGN.md](docs/DESIGN.md)             | The visual design system                                               |
| [CHANGELOG.md](CHANGELOG.md)                 | Release notes                                                          |

## Development

```sh
npm install
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
npm run db:migrate -w @synclab/server && npm run db:seed -w @synclab/server
npm run runtimes:build   # sandbox images, for running code from the dev worker
npm run dev              # API on :4000, web on :3000, worker
```

Checks: `npm run typecheck`, `npm run lint`, `npm test`. With the Docker stack running: `npm run test:sandbox`, `npm run test:api`, `npm run test:e2e`, `npm run bench:ws`, `npm run lighthouse`. See [CLAUDE.md](CLAUDE.md) for the full command list.

## License

MIT, see [LICENSE](LICENSE).

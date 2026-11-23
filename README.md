# SyncLab

A self-hosted collaborative development environment: co-edit code in real time, sketch on a shared whiteboard, and run C++, Python or JavaScript in isolated sandbox containers, with everyone in the room seeing the output.

> Work in progress. See [docs/PROGRESS.md](docs/PROGRESS.md) for the current phase.

## Quickstart

```sh
cp .env.example .env
docker compose up --build
```

Open https://localhost:8443. The certificate comes from Caddy's local CA. Accept it once in your browser, or trust the root certificate as described in `docs/DEPLOYMENT.md`.

## Development

```sh
npm install
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d postgres redis
npm run dev
```

See [CLAUDE.md](CLAUDE.md) for all commands and [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the design.

## License

MIT

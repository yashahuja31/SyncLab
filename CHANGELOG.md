# Changelog

All notable changes to SyncLab. Versions follow [Semantic Versioning](https://semver.org/).

## Unreleased

### Landing page

- New sections below the original content, which is unchanged: a language explorer with the real starter program of each of the ten languages and what it prints for a name you type; a tour of real screens (run history, viewers, members and roles, the command palette); a small sketchpad to try the whiteboard tools (nothing is saved or sent); the measured benchmark, read from `bench/results.json` at build time; common questions; and a closing call to action.
- Calm motion: the hero text rises in on load, and sections rise into place as they scroll into view; code lines and answers fade in. Only opacity and transform are animated, and `prefers-reduced-motion` turns it off.

### Documentation

- Expanded the README with project details and separate Docker Compose and source-development setup instructions, including Windows PowerShell commands.
- Added a documentation index and clarified local HTTP, public HTTPS, test prerequisites, and the historical status of the progress log.

### Coding assistant preview

- Added a right-side room assistant with Ask, Explain, Review, Fix and Suggest tests modes, and OpenAI, Anthropic and Gemini BYOK connections.
- Provider keys are encrypted at rest and remain private unless their owner shares access with the room or selected members. Fix-mode file replacement requires confirmation.

## 1.0.0 (2026-11-26)

The first release: a self-hosted, room-based workspace where a group edits a project in real time, sketches on a shared whiteboard, and runs the code in a sandbox, with everyone seeing the output.

### Rooms and accounts

- Accounts with built-in sign-in (argon2id, rotating refresh tokens with reuse detection, lockout after repeated failures) or optional Clerk sign-in.
- Rooms with owner, editor and viewer roles, invite links that can be regenerated or turned off, and role changes and removals that take effect on live connections at once.
- Profile, appearance (light, dark or system, six accents) and editor preferences, saved to the account.

### Collaborative editing

- Monaco bound to Yjs: live cursors and selections with names, offline edits that merge on reconnect, and viewers who can follow along but never change anything (enforced on the server).
- Projects: a shared tree of files and folders per room with create, rename, drag-and-drop move, delete, file and folder upload, ZIP download, and dots showing who has each file open.
- Ten languages: Python, JavaScript, TypeScript, Java, C++, C, C#, Go, Rust and PHP, each with a starter template and syntax highlighting. In a one-file room, switching language keeps each language's code in the room and loads the template the first time.

### Whiteboard

- Rectangles, ellipses, lines, arrows, text and freehand pen, with colors, selection, move and resize, per-user undo and redo, pan and zoom, live pointers, and PNG or SVG export.

### Running code

- Run the open program with the whole project and the console's input; the result appears in every member's console, with a history of recent runs.
- Each run gets fresh containers with no network, a read-only root filesystem, no capabilities, an unprivileged user, and limits on memory, CPU, processes, open files, time and output. Compiled languages build in a separate container with their own limits. Optional gVisor.
- One unfinished run per user and a limited queue per room, admitted atomically in Redis; a stalled run fails rather than running twice.

### Operations and security

- One `docker compose up --build` from a clean clone; plain HTTP on localhost by default and optional HTTPS with automatic certificates through Caddy for public installs; migrations and demo data applied by a one-shot service.
- Strict Content Security Policy, no third-party assets, and the Docker socket reached only through a restricted proxy.
- Prometheus metrics for the API and the worker, structured JSON logs with request ids, graceful shutdown that lets running jobs finish.
- Production builds ship no source maps, and the interactive API docs are off in production unless `API_DOCS=true`.

### Quality

- Unit and integration coverage, real-container sandbox tests including hostile programs, a Postman collection, and Playwright scenarios for collaboration, accessibility with axe, and visual snapshots. Test counts and performance measurements change over time; see [docs/TESTING.md](docs/TESTING.md) for dated results and current suite totals.

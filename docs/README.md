# Documentation guide

This directory contains the engineering and operations documentation for SyncLab. Begin with the [project README](../README.md) for the feature overview and commands to run the app locally.

## Guides

| Document                                   | Use it for                                                                                               |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| [Deployment](DEPLOYMENT.md)                | Docker Compose installs, HTTPS, configuration, demo accounts, upgrades, backups, and operations          |
| [Architecture](ARCHITECTURE.md)            | Service boundaries, database and Yjs data, WebSocket flows, execution, persistence, and metrics          |
| [API](API.md)                              | REST endpoints, request conventions, execution payloads, room events, and WebSocket close codes          |
| [Security](SECURITY.md)                    | Threat model, sandbox controls, account and browser protections, scan records, and vulnerability reports |
| [Testing](TESTING.md)                      | Test commands, required infrastructure, suite coverage, and dated verification results                   |
| [Design system](DESIGN.md)                 | Visual principles, tokens, typography, themes, motion, and accessibility                                 |
| [Decision log](DECISIONS.md)               | Rationale for significant design and implementation choices                                              |
| [Progress log](PROGRESS.md)                | Historical implementation phases and release status                                                      |
| [Screenshot review](screenshots/REVIEW.md) | Findings and fixes from visual review sessions                                                           |

The root-level [changelog](../CHANGELOG.md) records shipped changes. [CLAUDE.md](../CLAUDE.md) contains repository workflow notes for coding agents. The hidden [`.claude/agents/`](../.claude/agents/) directory contains test-writing, test-running, and API review prompts; [`.claude/commands/phase-check.md`](../.claude/commands/phase-check.md) coordinates that review workflow in Claude Code.

## Keeping these docs accurate

- Treat the source, workspace scripts, Compose files, and `.env.example` as the operational source of truth. Update the relevant guide when behavior or commands change.
- Keep dated test results in [Testing](TESTING.md); do not copy old verification numbers into current setup instructions.
- Keep historical phase details in [Progress](PROGRESS.md) and visual findings in the screenshot review log. The README and this index are the entry points for current project use.
- Never publish secrets from a local `.env` file. Use `.env.example` when documenting configuration.

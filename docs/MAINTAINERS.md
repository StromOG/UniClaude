# Maintainers

This document lists the maintainers and subsystem ownership areas for **Uni-Claude**.

## Active Maintainers

| Area | Primary Scope | Owner |
| --- | --- | --- |
| Ecosystem, Proxy Runtime & Web UI | `src/uni_claude/runtime/`, `src/uni_claude/application/`, `src/uni_claude/api/` | Uni-Claude Maintainers |
| CLI, Launchers & Auto-Start Shims | `src/uni_claude/cli/`, `src/uni_claude/harnesses/` | Uni-Claude Maintainers |
| Provider Adapters & Quota Sync | `src/uni_claude/providers/`, `src/uni_claude/config/` | Uni-Claude Maintainers |
| Messaging Bots & Voice | `src/uni_claude/messaging/` | Uni-Claude Maintainers |
| Release, Packaging & CI | `scripts/`, `.github/` | Uni-Claude Maintainers |

## Attribution

- **Uni-Claude**: Ecosystem architecture, `/uni-*` command engine, MCP server, pooled multi-key quota tracker, intelligent routing, Admin UI revamp, and silent auto-start.
- **Upstream origin**: Originally forked from [Free Claude Code](https://github.com/Alishahryar1/free-claude-code) (`Copyright (c) 2026 Ali Khokhar`, licensed under `AGPL-3.0-only`). See [NOTICE](../NOTICE) for full attribution.

For issue triage and release policies, see [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).

# Contributing to Uni-Claude

Thank you for helping improve Uni-Claude. Every change must keep the local proxy fast, type-safe, and reliable across all interfaces (CLI, Claude integrations, MCP, messaging bots, and Admin UI).

## Local Development Setup

### Prerequisites

- Python `3.14.10` (managed automatically by `uv`)
- [uv](https://github.com/astral-sh/uv) `>= 0.13.7`
- Optional for browser tests: Playwright Chromium

### Bootstrap Workspace

Windows PowerShell:

```powershell
.\scripts\setup.ps1
# Optional: include Playwright Chromium for E2E UI tests
.\scripts\setup.ps1 -WithPlaywright
```

macOS / Linux:

```bash
./scripts/setup.sh
# Optional: include Playwright Chromium for E2E UI tests
./scripts/setup.sh --with-playwright
```

To install editable CLI tools globally:

```powershell
$env:SETUPTOOLS_SCM_PRETEND_VERSION = "0.1.0"
uv tool install --editable . --force
```

## Architecture & Module Boundaries

Module dependencies are enforced by automated contract tests in [tests/contracts/test_import_boundaries.py](tests/contracts/test_import_boundaries.py):

- `uni_claude.core` — pure shared state, locks, atomic JSON, quota tracker, smart routing
- `uni_claude.config` — schema, settings composition, env persistence (`ManagedConfigStore`)
- `uni_claude.providers` — upstream API adapters, OAuth, official quota sync
- `uni_claude.application` — shared command engine, aliases, MCP server, code sessions
- `uni_claude.api` — FastAPI routes (`/v1/*`, `/admin/*`, `/mcp`, inline commands); **cannot** import `config.loader` or `runtime`
- `uni_claude.messaging` — Telegram/Discord transport; only imports `uni_claude.core`
- `uni_claude.cli`, `uni_claude.harnesses` — user launchers, PATH shims, Claude slash-command installer
- `uni_claude.runtime` — top-level composition root wiring everything together

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the full design.

## Coding & Quality Standards

Uni-Claude enforces strict static checks on every pull request:

1. **No type suppressions or legacy annotations**:
   - `# type: ignore`, `# ty: ignore`, `# pyrefly: ignore`, and `from __future__ import annotations` are banned across `.py` / `.pyi`.
2. **Strict Pyrefly typing**:
   - `explicit-any-use = "error"`, `no-any-return = "error"`, `unknown-return-type = "error"`, `unknown-attribute-type = "error"`.
   - Prefer `dataclasses.replace()`, `TypedDict` / `Protocol`, and explicit narrowing over dynamic dicts.
3. **Formatting & Linting**:
   - Enforced via `ruff format` and `ruff check`.
4. **Admin JS / CSS invariants**:
   - Check JS syntax with `node --check src/uni_claude/api/admin_static/*.js`.
   - Never break responsive layout (`390px` mobile width must have zero horizontal scroll).
   - Never expose complete API keys in logs, responses, or snapshots.

## Verification Before Opening a PR

Windows PowerShell:

```powershell
# Static checks (suppressions, ruff-format, ruff-check, pyrefly)
.\scripts\ci.ps1 -Only suppressions,ruff-format,ruff-check,pyrefly

# Python unit, contract & API suite
uv run pytest tests/ -q --tb=short

# Playwright Chromium E2E tests
uv run pytest e2e -n 4 -q --tb=short
```

macOS / Linux:

```bash
./scripts/ci.sh --only suppressions,ruff-format,ruff-check,pyrefly
uv run pytest tests/ -q --tb=short
uv run pytest e2e -n 4 -q --tb=short
```

Note on Windows hosts without Developer Mode: symlink tests in `tests/cli/test_macos_app.py` require symlink privileges (`WinError 1314`) and are verified on macOS/Linux CI runners.

## Pull Request Process

1. Keep changes focused and modular; avoid duplicating business logic across interfaces (extend [`ecosystem_commands.py`](src/uni_claude/application/ecosystem_commands.py) via `CommandBackendPort` instead).
2. Update relevant docs under `README.md` or `docs/*.md` when adding commands, providers, or config fields.
3. Add or update deterministic tests under `tests/` (and `e2e/` for Admin UI changes).
4. Complete the checklist in [`.github/PULL_REQUEST_TEMPLATE.md`](.github/PULL_REQUEST_TEMPLATE.md).

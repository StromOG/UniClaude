# Uni-Claude Architecture

## Module Layering & Contracts

Import boundaries are enforced by [`tests/contracts/test_import_boundaries.py`](../tests/contracts/test_import_boundaries.py) and `pyrefly` strict mode (`0 diagnostics`):

```text
core        ──▶  (zero internal dependencies; atomic JSON, locks, quota, routing, ecosystem state)
  ▲
config      ──▶  schema, provider catalog (61 providers), ManagedConfigStore (.env), smart key detection
  ▲
providers   ──▶  Anthropic / OpenAI / Responses / Gemini adapters, OAuth, official quota sync
  ▲
application ──▶  ecosystem_commands, model_aliases, mcp_server, code_sessions, routing
  ▲
  ├── api        FastAPI proxy (/v1/*), Admin UI & REST (/admin/*), inline commands, /mcp (cannot import config.loader or runtime)
  ├── cli        uni CLI, harness launchers, silent background daemon, PATH shims
  ├── harnesses  Claude Code commands & MCP installer, VS Code, JetBrains, Codex, DeepSeek
  └── messaging  Telegram & Discord bots (imports only core inside messaging package)
  ▲
runtime     ──▶  ApplicationRuntime composition root implementing ApiServices & CommandBackendPort
```

## Unified Persistence & State Synchronization

Every surface (CLI, Web Admin UI, Claude slash commands, MCP tools, proxy inline fast-path, messaging bots) reads and mutates the same files under `~/.uni-claude/`:

| File | Owner | Schema / Versioning | Purpose |
| --- | --- | --- | --- |
| `~/.uni-claude/.env` | `ManagedConfigStore` | `UNI_CLAUDE_CONFIG_SCHEMA=2` | API keys, active `MODEL`, tier overrides (`MODEL_FABLE/OPUS/SONNET/HAIKU`), smart routing settings, messaging & proxy config |
| `~/.uni-claude/ecosystem.json` | `EcosystemStateStore` | `ECOSYSTEM_SCHEMA_VERSION=1` | Custom aliases, default alias, active routing profile, pinned/favorite/recent models, switch history, alert preferences, auto-start & inline-command flags |
| `~/.uni-claude/quota_usage.json` | `QuotaUsageTracker` | Debounced 5s + on shutdown | Per-provider, per-key, per-model request/token/cost buckets, official balance snapshots, daily/monthly rollups, deduplicated alert history |
| `~/.uni-claude/shims/` | `autostart.py` | OS scripts (`.cmd` / sh) | Optional per-harness PATH interceptors that auto-start Uni-Claude in background before exec'ing the target CLI |

### Crash & Concurrency Safety

- All JSON writes go through [`atomic_json.py`](../src/uni_claude/core/atomic_json.py) using `InterprocessFileLock`, temp-file `os.replace`, and automatic `.bak` fallback if a primary JSON file is damaged.
- [`ecosystem_state.py`](../src/uni_claude/core/ecosystem_state.py) caches state using `(mtime_ns, size)` stat checks so cross-process edits made from CLI, MCP, or Web UI become immediately visible with near-zero read overhead.
- If a parent shell exports `MODEL` as a process environment variable (`source == "env"`), `_RuntimeCommandBackend.apply_config_values` returns an explicit error instead of reporting a fake persistent model switch.

## Zero-Token Inline Command Fast-Path

[`src/uni_claude/api/inline_commands.py`](../src/uni_claude/api/inline_commands.py) checks incoming `/v1/messages` payloads **only** on loopback clients when `proxy_inline_commands` is enabled and the trimmed user prompt begins with `/` matching a Uni-Claude command or alias (`PRIMARY_COMMANDS` / `state.command_aliases`):

- Regular coding prompts skip cleanly after a single prefix check — **zero upstream latency penalty, zero added prompt tokens, zero altered messages**.
- Matched commands execute in-process via `execute_ecosystem_command()` and return a standard Anthropic JSON message or SSE stream with `"usage": {"input_tokens": 0, "output_tokens": 0}` and `X-Uni-Claude-Command` header.

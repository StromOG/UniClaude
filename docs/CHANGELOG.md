# Changelog

All notable changes to **Uni-Claude** are documented here.

## Unreleased — Ecosystem Upgrade & Admin UI Revamp

### Added
- **Unified `/uni-*` Command Engine** (`src/uni_claude/application/ecosystem_commands.py`):
  - Added 30 primary slash commands (`/uni`, `/uni-help`, `/uni-status`, `/uni-version`, `/uni-about`, `/uni-model`, `/uni-models`, `/uni-alias`, `/uni-profile`, `/uni-pin`, `/uni-favorite`, `/uni-recent`, `/uni-compare`, `/uni-quota`, `/uni-usage`, `/uni-cost`, `/uni-limits`, `/uni-keys`, `/uni-provider`, `/uni-alerts`, `/uni-history`, `/uni-settings`, `/uni-reset`, `/uni-sync`, `/uni-logs`, `/uni-doctor`, `/uni-backup`, `/uni-restore`, `/uni-shortcuts`, `/uni-quick`) and 13 default shorthand aliases (`/um`, `/umodel`, `/uq`, `/us`, `/uh`, `/ua`, `/uk`, `/up`, `/uf`, `/ur`, `/uc`, `/ul`, `/uv`).
- **Model Alias & Intelligent Routing Engine** (`src/uni_claude/application/model_aliases.py`, `src/uni_claude/core/ecosystem_state.py`):
  - Persistent custom aliases (`~/.uni-claude/ecosystem.json`) + semantic roles (`fast`, `smart`, `coding`, `balanced`, `cheap`, `default`).
  - Five routing profiles (`fast`, `smart`, `balanced`, `economy`, `custom`) mapping onto core routing strategies with no silent unintended fallback.
- **Pooled API Quota Tracker & Official Balance Sync** (`src/uni_claude/core/quota_tracker.py`, `src/uni_claude/providers/quota_sync.py`):
  - Automatic request/token telemetry ingestion from proxy streams (`input_tokens`, `output_tokens`, daily & monthly buckets, USD cost estimates).
  - Official live balance sync for **OpenRouter**, **DeepSeek**, and **SiliconFlow** with shared-account deduplication (`account` vs `key` scope).
  - Deduplicated cooldown alert notifications for low headroom, rate limits, and auth quarantines.
- **Zero-Token Inline Commands & MCP Server** (`src/uni_claude/api/inline_commands.py`, `src/uni_claude/application/mcp_server.py`):
  - `/v1/messages` intercepts standalone `/uni*` commands on loopback (`input_tokens: 0, output_tokens: 0`) for both JSON and SSE streams.
  - Native JSON-RPC 2.0 MCP endpoint at `POST /mcp` plus `uni mcp serve` stdio bridge (`uni_command`, `uni_model_switch`, `uni_quota`, `uni_alias`, `uni_status`).
- **Claude Slash Commands & Targeted Background Auto-Start** (`src/uni_claude/harnesses/claude_commands.py`, `src/uni_claude/cli/autostart.py`):
  - Generates 43 native `~/.claude/commands/*.md` files and registers `mcpServers["uni-claude"]` in Claude Code & Claude Desktop configs.
  - Silent background server daemon (`silent`, `tray`, `terminal`), OS login auto-start, and per-harness PATH shims (`~/.uni-claude/shims/`).
- **Revamped Admin Web UI** (`src/uni_claude/api/admin_static/`):
  - **Quota & Usage** view (`/admin/quota`) with SVG headroom ring, provider breakdown cards, daily bar chart, routing profiles, and inline alias editor.
  - Topbar active model switcher (`#topbarActiveModelBtn`) and `Ctrl+K` Command Palette live `/` command execution.
  - **Integrations Hub** with 3 sub-tabs (**CLI Harnesses**, **SDK & IDE Snippets**, **Slash Commands & Auto-Start**) and `/admin/api/integrations/harnesses`.
  - **Smart Key Setup** one-paste API key auto-detection (`uni setup --key` and Admin Quick Add Key bar) + `setup.ps1` / `setup.sh`.
- **Messaging Bot Integration** (`src/uni_claude/messaging/`):
  - Telegram & Discord command dispatch supporting `/uni-*` commands and aliases cleanly within import boundary rules.

### Changed & Improved
- Renamed package, branding, wordmarks, CLI entrypoints (`uni`, `uni-claude`, `uc-*`), and config paths (`~/.uni-claude/`) across the codebase.
- Improved process-env safety check in `_RuntimeCommandBackend.apply_config_values` so `MODEL` overrides in shell env cannot silently mask `.env` persistence.
- Fixed narrow-viewport (`390px`) responsive wrapping in Admin UI `.topbar-actions`.
- Updated `LICENSE` and added `NOTICE`, `CONTRIBUTING.md`, `MAINTAINERS.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, and `docs/*.md`.

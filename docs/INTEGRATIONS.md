# Ecosystem Integrations & Auto-Start

## Integration Capabilities Matrix

| Environment | Integration Mechanism | Capabilities | Limitations & Alternatives |
| --- | --- | --- | --- |
| **Claude Code CLI** | Native Markdown slash commands in `~/.claude/commands/` + `mcpServers["uni-claude"]` in `~/.claude.json` + proxy `/v1/messages` inline interceptor | `/uni-model`, `/um`, `/uq`, `/us`, `/uh`, MCP tool calls, tier routing (`Fable/Opus/Sonnet/Haiku`), zero-token proxy commands | Commands live locally; requires `uni commands install` (or **Integrations -> Slash Commands & Auto-Start**) |
| **Claude Desktop** | `mcpServers["uni-claude"]` in `claude_desktop_config.json` (`uni mcp serve`) + proxy config | Interactive MCP tools (`uni_command`, `uni_model_switch`, `uni_quota`, `uni_alias`, `uni_status`) and prompts directly inside Desktop conversations | Claude Desktop does not let third-party tools register bare custom slash commands directly into its composer outside MCP; MCP tools/prompts provide the native integration |
| **Claude Web (`claude.ai`)** | No local filesystem or local hook execution inside Anthropic's hosted browser tab | — | **Honest limitation**: `claude.ai` runs on Anthropic's servers and cannot invoke local binaries natively without a browser extension or custom remote MCP connector. **Alternative**: run local Claude Code/Desktop, VS Code Chat, or Uni-Claude browser Code Sessions (`localhost:8082/admin`), or connect an HTTP MCP client to `POST /mcp` |
| **Terminal (`uni`)** | `uni` & `uc-*` CLI entrypoints + `~/.uni-claude/shims/` | Full command parity, interactive TTY model picker, scriptable JSON/text output, daemon lifecycle, no browser required | None |
| **IDEs & Desktop Harnesses** | Automated config adapters (`uc-*` + Admin **Integrations** tab) | VS Code Claude Code, VS Code Chat, Codex CLI/App/VS Code, JetBrains ACP, DeepSeek Desktop, OpenCode, Cline, Pi, Hermes, Grok Build, Muse, Aider, Antigravity CLI | Host IDE/app must be installed locally under the same user account and restarted after connecting |
| **Web Admin UI** | FastAPI static SPA (`localhost:8082/admin`) | 5 themes, custom accent/density/font presets, **Quota & Usage** visualizer (`/admin/quota`), Command Palette (`Ctrl+K`) running live `/uni-*` commands, Code Sessions, Diagnostics | Loopback-scoped unless behind authenticated reverse proxy / Proxy Auth |
| **Telegram & Discord** | Long-running bot adapters (`runtime/messaging_service.py`) | Remote coding tasks, `/uni-*` & alias commands, `/stats`, `/stop`, `/clear`, voice notes | Disabled until bot token & allowlisted IDs are configured |

## Installing Claude Commands & MCP

From CLI:

```bash
uni commands install     # Writes 43 files to ~/.claude/commands/ + registers MCP in Claude Code & Desktop
uni commands status      # Shows installation counts and MCP connection state
uni commands uninstall   # Cleanly removes Uni-Claude-owned command files & MCP entries
```

From Web UI:
Open **Admin -> Integrations -> Slash Commands & Auto-Start** and click **Install Commands & MCP**.

## Silent Background Mode & Targeted Agent Auto-Start

Run Uni-Claude without leaving a terminal window open:

- **Background modes**:
  - `silent` — Detached background server with zero console window (`wscript` `.vbs` launcher / `CREATE_NO_WINDOW` on Windows, detached background process on macOS/Linux)
  - `tray` — System tray / menu bar launcher (`uc-desktop`)
  - `terminal` — Foreground interactive console (`uni serve`)
- **Login Auto-Start**:
  - Toggle with `uni autostart enable` / `uni autostart disable` (Windows Startup `.vbs` / macOS LaunchAgent / Linux systemd/autostart desktop entry).
- **Targeted Per-Harness Shims**:
  - Enable shims for only the coding agents you use (`claude`, `codex`, `opencode`, `aider`, `cline`, `pi`, `hermes`, `dsh`, `grok`, `muse`, `agy`).
  - Place `~/.uni-claude/shims` ahead of global tool bins on `PATH` — launching `claude` or `codex` silently ensures Uni-Claude is running on `127.0.0.1:8082` in the background before handing off to the real binary.

```bash
uni autostart mode silent
uni autostart enable
uni autostart shim claude on
uni autostart shim codex on
uni autostart status
```

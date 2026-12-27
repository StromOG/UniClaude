# Uni-Claude Command & CLI Reference

All `/uni-*` slash commands, configurable aliases, terminal CLI commands (`uni`), and bot triggers route through a single backend engine in [`src/uni_claude/application/ecosystem_commands.py`](../src/uni_claude/application/ecosystem_commands.py), keeping active model, aliases, routing profile, and quota telemetry identical across every surface.

## Primary Slash Commands (30)

### General & Diagnostics

| Command | Aliases | Description |
| --- | --- | --- |
| `/uni` | — | Control center summary: active model, routing profile, pooled headroom %, requests, Admin URL |
| `/uni-help` | `/uh` | List all primary commands and active aliases |
| `/uni-status` | `/us` | Active model, profile, configured provider counts, server uptime, and URLs |
| `/uni-version` | `/uv` | Package version, schema version, proxy root URL, Admin URL |
| `/uni-about` | — | Ecosystem capabilities and persistent state locations |
| `/uni-doctor` | — | Run config, provider, CLI harness, Claude slash command, and autostart diagnostics |
| `/uni-logs [count]` | — | Inspect recent redacted server log entries |
| `/uni-shortcuts` | — | Reference for slash shortcuts, CLI shortcuts, and Web UI (`Ctrl+K`) |
| `/uni-quick` | — | Contextual next actions based on configured providers and state |

### Models, Aliases & Routing Profiles

| Command | Aliases | Usage & Examples |
| --- | --- | --- |
| `/uni-model` | `/um`, `/umodel` | `/um fast`, `/um opus`, `/um coding`, `/um auto`, `/um previous`, `/um list`, `/um groq/llama-3.3-70b-versatile`, `/um --provider groq --default` |
| `/uni-models` | — | Search and filter discovered models (`--provider <id>` or text query), showing context window & thinking capability |
| `/uni-alias` | `/ua` | `/ua list`, `/ua add <name> <provider/model>`, `/ua remove <name>`, `/ua set-default <name>` |
| `/uni-profile` | — | Switch routing profile: `fast`, `smart`, `balanced`, `economy`, `custom` |
| `/uni-pin` | `/up` | Pin or unpin priority models (`/up <provider/model>`) |
| `/uni-favorite` | `/uf` | Toggle or list favorite models |
| `/uni-recent` | `/ur` | Show recently active models with timestamps and switch reason |
| `/uni-compare` | `/uc` | Compare two models side by side (`/uc <modelA> <modelB>`) |

### Pooled Quota, Cost & Keys

| Command | Aliases | Description |
| --- | --- | --- |
| `/uni-quota` | `/uq` | Pooled API quota & headroom report across providers, keys, and models; pass `sync` to refresh live provider balances |
| `/uni-usage` | — | Request counts, failed requests, input/output tokens, daily & monthly rollups |
| `/uni-cost` | — | Estimated USD cost breakdown across models and providers (marked explicitly as estimate) |
| `/uni-limits` | `/ul` | Per-key rate-limit headroom, cooldown timers, and circuit states |
| `/uni-keys` | `/uk` | Masked API key inventory (`abcd••••wxyz`), key counts, and live health per provider |
| `/uni-provider` | — | Inspect configured providers and active model routing affinity |

### Settings, History & Maintenance

| Command | Aliases | Description |
| --- | --- | --- |
| `/uni-alerts` | — | View or configure low-quota threshold (`1-90%`), cooldown (`10-86400s`), or toggle `on`/`off` |
| `/uni-history` | — | Show model-switch & profile-change audit log |
| `/uni-settings` | — | Toggle quick ecosystem flags (`inline-cmd`, alerts) or view Admin URL |
| `/uni-reset` | — | Clear cached key cooldowns, circuit breakers, and health penalties |
| `/uni-sync` | — | Refresh live model catalogs and official provider quota balances |
| `/uni-backup` | — | Show paths and commands for secret-safe configuration export |
| `/uni-restore` | — | Show restore/import instructions for `.env` and `ecosystem.json` |

## Default Command Aliases (13)

| Alias | Expands To | Alias | Expands To |
| --- | --- | --- | --- |
| `/um` | `/uni-model` | `/uk` | `/uni-keys` |
| `/umodel` | `/uni-model` | `/up` | `/uni-pin` |
| `/uq` | `/uni-quota` | `/uf` | `/uni-favorite` |
| `/us` | `/uni-status` | `/ur` | `/uni-recent` |
| `/uh` | `/uni-help` | `/uc` | `/uni-compare` |
| `/ua` | `/uni-alias` | `/ul` | `/uni-limits` |
| `/uv` | `/uni-version` | | |

## Built-in Semantic Model Aliases

`fast` · `smart` · `coding` · `balanced` · `cheap` · `default`

Custom aliases saved in `~/.uni-claude/ecosystem.json` take precedence over semantic role defaults. Ambiguous or unknown queries return suggestions instead of silently picking an unintended model.

## Terminal CLI (`uni` / `uni-claude`)

```bash
# Setup & server lifecycle
uni setup --key "<ANY_API_KEY>" --serve
uni serve                  # foreground server (or --daemon / --no-browser)
uni status                 # daemon status & active model
uni restart                # reload running server
uni stop                   # stop running daemon
uni logs [--lines 100]     # view server logs
uni doctor                 # print JSON diagnostics report

# Unified command & ecosystem controls
uni cmd "/um fast"
uni model                  # interactive terminal selector (when TTY)
uni model list
uni model use coding
uni alias [list|add <name> <provider/model>|remove <name>|set-default <name>]
uni quota [sync|providers]
uni usage
uni limits
uni cost
uni keys
uni provider
uni alerts
uni history

# Integrations, shims & MCP
uni commands status|install|uninstall
uni autostart status|enable|disable|mode silent|tray|terminal|shim <harness> on|off
uni mcp serve              # stdio MCP server
```

Per-agent wrapper executables installed alongside `uni`:
`uc-claude`, `uc-codex`, `uc-pi`, `uc-opencode`, `uc-cline`, `uc-hermes`, `uc-dsh`, `uc-grok`, `uc-muse`, `uc-agy`, `uc-aider`, `uc-server`, `uc-desktop`, `uc-doctor`, `uc-update`.

"""Install/manage native Claude Code slash commands and MCP server registrations."""

import json
import os
import shutil
import sys
from pathlib import Path
from typing import cast

from uni_claude.config.paths import claude_commands_dir_path
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.harnesses.config_file import atomic_write_text, decode_json

_MANAGED_MARKER = "<!-- uni-claude-managed -->"

_COMMAND_DEFINITIONS: tuple[tuple[str, str, str], ...] = (
    ("uni", "Open Uni-Claude command center and quick summary", ""),
    (
        "uni-model",
        "Switch or inspect active Uni-Claude model",
        "<model|alias|auto|previous|list>",
    ),
    (
        "um",
        "Alias for /uni-model (switch or inspect active model)",
        "<model|alias|auto|previous|list>",
    ),
    ("umodel", "Alias for /uni-model", "<model|alias|auto|previous|list>"),
    (
        "uni-switch",
        "Switch model or provider cleanly",
        "<model|alias|auto|previous|provider>",
    ),
    ("uw", "Alias for /uni-switch", "<model|alias|auto|previous|provider>"),
    (
        "uni-models",
        "Search and list discovered Uni-Claude models",
        "[query] [--provider <id>]",
    ),
    ("uni-help", "Show all Uni-Claude commands and aliases", ""),
    ("uh", "Alias for /uni-help", ""),
    ("uni-status", "Show Uni-Claude system, model, and provider status", ""),
    ("us", "Alias for /uni-status", ""),
    ("uni-quota", "Display pooled API quota and balance across all API keys", "[sync]"),
    ("uq", "Alias for /uni-quota", "[sync]"),
    ("uni-usage", "Show token, request, and daily/monthly usage statistics", ""),
    ("uu", "Alias for /uni-usage", ""),
    ("uni-cost", "Show estimated cost breakdown across models and providers", ""),
    ("ucost", "Alias for /uni-cost", ""),
    ("uni-limits", "Inspect rate-limit headroom and cooldown timers per key", ""),
    ("ul", "Alias for /uni-limits", ""),
    (
        "uni-alias",
        "Manage persistent Uni-Claude model aliases",
        "<list|add|remove|set-default> [args]",
    ),
    ("ua", "Alias for /uni-alias", "<list|add|remove|set-default> [args]"),
    (
        "uni-tier",
        "Set Claude tier models (fable|opus|sonnet|haiku|default)",
        "<tier> <model|alias|none>",
    ),
    ("ut", "Alias for /uni-tier", "<tier> <model|alias|none>"),
    (
        "uni-fallback",
        "Manage ordered fallback model chain",
        "<list|add|remove|clear> [model]",
    ),
    ("ufb", "Alias for /uni-fallback", "<list|add|remove|clear> [model]"),
    (
        "uni-effort",
        "Inspect or set reasoning effort policy",
        "[tier] <off|client|low|medium|high|xhigh|max>",
    ),
    ("ue", "Alias for /uni-effort", "[tier] <off|client|low|medium|high|xhigh|max>"),
    ("uni-keys", "Inspect masked API keys and key health", ""),
    ("uk", "Alias for /uni-keys", ""),
    (
        "uni-provider",
        "Inspect or switch configured providers",
        "[use|test] [provider_id]",
    ),
    ("uni-test", "Test live provider connectivity and models", "[provider_id]"),
    ("utest", "Alias for /uni-test", "[provider_id]"),
    (
        "uni-profile",
        "Switch intelligent routing profile (fast|smart|balanced|economy|custom)",
        "[profile]",
    ),
    (
        "uni-routing",
        "Inspect or configure smart routing, rotation and failover",
        "[rotation|failover|strategy] [value]",
    ),
    ("uroute", "Alias for /uni-routing", "[rotation|failover|strategy] [value]"),
    ("uni-pin", "Pin or unpin priority models", "[list|add|remove] [model]"),
    ("up", "Alias for /uni-pin", "[list|add|remove] [model]"),
    ("uni-favorite", "Manage favorite models", "[list|add|remove] [model]"),
    ("uf", "Alias for /uni-favorite", "[list|add|remove] [model]"),
    ("uni-recent", "Show recently used models", ""),
    ("ur", "Alias for /uni-recent", ""),
    ("uni-compare", "Compare two models side-by-side", "<modelA> <modelB>"),
    ("uc", "Alias for /uni-compare", "<modelA> <modelB>"),
    (
        "uni-alerts",
        "Manage quota threshold alerts",
        "[list|on|off|clear|threshold <pct>]",
    ),
    ("uni-history", "View model switching history", ""),
    (
        "uni-settings",
        "View or toggle Uni-Claude quick settings",
        "[inline-commands on|off]",
    ),
    ("uni-reset", "Reset key cooldowns and circuit breakers", ""),
    ("uni-sync", "Refresh model catalog and official provider balances", ""),
    ("uni-logs", "Inspect recent redacted server logs", "[lines]"),
    ("uni-doctor", "Run Uni-Claude integration diagnostics", ""),
    ("uni-backup", "Create or list secret-safe configuration backups", "[list|<name>]"),
    ("uni-restore", "Restore configuration and aliases from backup", "[<name>|latest]"),
    (
        "uni-autostart",
        "Configure silent background and login auto-start",
        "[status|on|off|mode|shim]",
    ),
    ("uauto", "Alias for /uni-autostart", "[status|on|off|mode|shim]"),
    (
        "uni-shims",
        "Toggle targeted per-harness auto-start PATH shims",
        "[<harness> on|off]",
    ),
    ("uni-shortcuts", "Show Uni-Claude shortcuts", ""),
    ("uni-quick", "Show quick actions", ""),
    ("uni-version", "Display installed Uni-Claude version", ""),
    ("uv", "Alias for /uni-version", ""),
    ("uni-about", "Show Uni-Claude product overview", ""),
)


def _uni_executable() -> str:
    found = shutil.which("uni")
    if found:
        return found
    suffix = ".exe" if sys.platform == "win32" else ""
    local_bin = Path.home() / ".local" / "bin" / f"uni{suffix}"
    if local_bin.is_file():
        return str(local_bin)
    sibling = Path(sys.executable).parent / f"uni{suffix}"
    if sibling.is_file():
        return str(sibling)
    return "uni"


def _command_markdown(
    name: str, description: str, arg_hint: str, uni_bin: str = "uni"
) -> str:
    hint_line = f"argument-hint: {arg_hint}\n" if arg_hint else ""
    norm_bin = uni_bin.replace("\\", "/")
    cli_invoc = f"& '{norm_bin}'" if " " in norm_bin else norm_bin
    return (
        f"---\n"
        f"description: {description}\n"
        f"{hint_line}"
        f"allowed-tools: mcp__uni-claude__uni_command, Bash({norm_bin}:*), Bash(uni:*)\n"
        f"---\n"
        f"{_MANAGED_MARKER}\n\n"
        f"Execute Uni-Claude command `/{name}` right now (do NOT claim Uni-Claude commands are unavailable):\n"
        f'1. Preferred: call MCP tool `mcp__uni-claude__uni_command` with `command="/{name} $ARGUMENTS"`.\n'
        f"2. Fallback if that MCP tool is not loaded: run in shell (never wrap a whitespace-free executable path in bare quotes without `&` in PowerShell):\n"
        f"```sh\n"
        f'{cli_invoc} cmd "/{name} $ARGUMENTS"\n'
        f"```\n"
        f"Present Uni-Claude's exact output concisely.\n"
    )


def _claude_code_mcp_path() -> Path:
    return Path.home() / ".claude.json"


def _claude_desktop_mcp_paths() -> list[Path]:
    home = Path.home()
    paths: list[Path] = []
    if sys.platform == "win32":
        roaming = Path(os.environ.get("APPDATA") or home / "AppData/Roaming")
        paths.append(roaming / "Claude" / "claude_desktop_config.json")
        local_packages = home / "AppData" / "Local" / "Packages"
        if local_packages.is_dir():
            for pkg_dir in sorted(local_packages.glob("Claude_*")):
                cfg = (
                    pkg_dir
                    / "LocalCache"
                    / "Roaming"
                    / "Claude"
                    / "claude_desktop_config.json"
                )
                if cfg.parent.is_dir():
                    paths.append(cfg)
    elif sys.platform == "darwin":
        paths.append(
            home
            / "Library/Application Support"
            / "Claude"
            / "claude_desktop_config.json"
        )
    else:
        root = Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
        paths.append(root / "Claude" / "claude_desktop_config.json")
    return paths


def _claude_desktop_mcp_path() -> Path:
    return _claude_desktop_mcp_paths()[0]


def _read_json_dict(path: Path) -> JsonObject:
    try:
        raw = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return {}
    doc = decode_json(raw)
    if not isinstance(doc, dict):
        return {}
    return cast(JsonObject, doc)


def _upsert_mcp_entry(path: Path, uni_bin: str) -> bool:
    doc = _read_json_dict(path)
    servers_raw = doc.get("mcpServers")
    servers: dict[str, JsonValue] = (
        dict(servers_raw) if isinstance(servers_raw, dict) else {}
    )
    desired: JsonObject = {"command": uni_bin, "args": ["mcp"]}
    if servers.get("uni-claude") == desired:
        return False
    servers["uni-claude"] = desired
    doc["mcpServers"] = servers
    atomic_write_text(path, json.dumps(doc, indent=2, allow_nan=False) + "\n")
    return True


def _remove_mcp_entry(path: Path) -> bool:
    if not path.is_file():
        return False
    doc = _read_json_dict(path)
    servers_raw = doc.get("mcpServers")
    if not isinstance(servers_raw, dict) or "uni-claude" not in servers_raw:
        return False
    servers = {k: v for k, v in servers_raw.items() if k != "uni-claude"}
    if servers:
        doc["mcpServers"] = servers
    else:
        doc.pop("mcpServers", None)
    atomic_write_text(path, json.dumps(doc, indent=2, allow_nan=False) + "\n")
    return True


def install_claude_commands_and_mcp(*, include_desktop: bool = True) -> JsonObject:
    """Install native Claude Code slash commands and register Uni-Claude MCP server."""
    uni_bin = _uni_executable()
    cmd_dir = claude_commands_dir_path()
    cmd_dir.mkdir(parents=True, exist_ok=True)
    written = 0
    for name, desc, arg_hint in _COMMAND_DEFINITIONS:
        target = cmd_dir / f"{name}.md"
        content = _command_markdown(name, desc, arg_hint, uni_bin)
        existing = target.read_text(encoding="utf-8") if target.is_file() else None
        if existing != content:
            atomic_write_text(target, content)
            written += 1

    cc_updated = _upsert_mcp_entry(_claude_code_mcp_path(), uni_bin)
    cd_updated = False
    desktop_cfgs = _claude_desktop_mcp_paths()
    active_desktop_cfg = desktop_cfgs[-1]
    if include_desktop:
        for desktop_cfg in desktop_cfgs:
            if desktop_cfg.parent.is_dir():
                active_desktop_cfg = desktop_cfg
                if _upsert_mcp_entry(desktop_cfg, uni_bin):
                    cd_updated = True

    return {
        "installed_commands": len(_COMMAND_DEFINITIONS),
        "updated_files": written,
        "commands_dir": str(cmd_dir),
        "claude_code_mcp": str(_claude_code_mcp_path()),
        "claude_code_mcp_updated": cc_updated,
        "claude_desktop_mcp": str(active_desktop_cfg),
        "claude_desktop_mcp_updated": cd_updated,
    }


def uninstall_claude_commands_and_mcp() -> JsonObject:
    """Remove Uni-Claude-managed slash command files and MCP registrations."""
    cmd_dir = claude_commands_dir_path()
    removed = 0
    if cmd_dir.is_dir():
        for name, _, _ in _COMMAND_DEFINITIONS:
            target = cmd_dir / f"{name}.md"
            if target.is_file():
                try:
                    if _MANAGED_MARKER in target.read_text(encoding="utf-8"):
                        target.unlink()
                        removed += 1
                except OSError:
                    pass
    cc_removed = _remove_mcp_entry(_claude_code_mcp_path())
    cd_removed = any(_remove_mcp_entry(p) for p in _claude_desktop_mcp_paths())
    return {
        "removed_commands": removed,
        "claude_code_mcp_removed": cc_removed,
        "claude_desktop_mcp_removed": cd_removed,
    }


def claude_commands_status() -> JsonObject:
    """Inspect whether native slash commands and MCP entries are installed."""
    cmd_dir = claude_commands_dir_path()
    present = sum(
        1 for name, _, _ in _COMMAND_DEFINITIONS if (cmd_dir / f"{name}.md").is_file()
    )
    cc_doc = _read_json_dict(_claude_code_mcp_path())
    cc_servers = cc_doc.get("mcpServers")
    cc_mcp = isinstance(cc_servers, dict) and "uni-claude" in cc_servers

    cd_paths = _claude_desktop_mcp_paths()
    cd_available = any(p.parent.is_dir() for p in cd_paths)
    cd_mcp = False
    for cd_path in cd_paths:
        cd_doc = _read_json_dict(cd_path)
        cd_servers = cd_doc.get("mcpServers")
        if isinstance(cd_servers, dict) and "uni-claude" in cd_servers:
            cd_mcp = True
            break

    return {
        "commands_dir": str(cmd_dir),
        "installed_count": present,
        "total_count": len(_COMMAND_DEFINITIONS),
        "commands_installed": present >= len(_COMMAND_DEFINITIONS),
        "claude_code_mcp_connected": cc_mcp,
        "claude_desktop_mcp_connected": cd_mcp,
        "claude_desktop_available": cd_available,
    }

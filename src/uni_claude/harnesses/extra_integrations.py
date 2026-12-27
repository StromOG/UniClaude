"""Real local config integrations for Cursor, Windsurf, and Continue.dev."""

import json
import shutil
import sys
from pathlib import Path

from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.harnesses.config_file import atomic_write_text

_MCP_ENTRY_KEY = "uni-claude"
_CONTINUE_TITLE = "Uni-Claude Proxy"


def _uni_command() -> str:
    found = shutil.which("uni")
    if found:
        return found
    suffix = ".exe" if sys.platform == "win32" else ""
    candidate = Path(sys.executable).parent / f"uni{suffix}"
    return str(candidate) if candidate.is_file() else "uni"


def _read_json_dict(path: Path) -> dict[str, object]:
    if not path.is_file():
        return {}
    try:
        loaded: object = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError, ValueError):
        return {}
    if isinstance(loaded, dict):
        return {str(k): v for k, v in loaded.items()}
    return {}


def _write_json_dict(path: Path, data: dict[str, object]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(data, indent=2) + "\n")


def _mcp_status(path: Path, *, app_label: str) -> JsonObject:
    data = _read_json_dict(path)
    servers = data.get("mcpServers")
    connected = isinstance(servers, dict) and _MCP_ENTRY_KEY in servers
    return {
        "connected": connected,
        "available": True,
        "config_path": str(path),
        "paths": {"config": str(path)},
        "update": {
            "state": "ready",
            "changed": False,
            "message": f"{app_label} MCP config {'connected' if connected else 'ready'}.",
        },
    }


def _mcp_connect(path: Path, *, port: int, app_label: str) -> JsonObject:
    data = _read_json_dict(path)
    raw_servers = data.get("mcpServers")
    servers: dict[str, object] = (
        {str(k): v for k, v in raw_servers.items()}
        if isinstance(raw_servers, dict)
        else {}
    )
    servers[_MCP_ENTRY_KEY] = {
        "command": _uni_command(),
        "args": ["mcp"],
        "env": {
            "UNI_CLAUDE_URL": f"http://127.0.0.1:{port}",
        },
    }
    data["mcpServers"] = servers
    _write_json_dict(path, data)
    return _mcp_status(path, app_label=app_label)


def _mcp_disconnect(path: Path, *, app_label: str) -> JsonObject:
    if path.is_file():
        data = _read_json_dict(path)
        raw_servers = data.get("mcpServers")
        if isinstance(raw_servers, dict) and _MCP_ENTRY_KEY in raw_servers:
            servers = {
                str(k): v
                for k, v in raw_servers.items()
                if str(k) != _MCP_ENTRY_KEY
            }
            data["mcpServers"] = servers
            _write_json_dict(path, data)
    return _mcp_status(path, app_label=app_label)


def cursor_config_path() -> Path:
    return Path.home() / ".cursor" / "mcp.json"


def windsurf_config_path() -> Path:
    return Path.home() / ".codeium" / "windsurf" / "mcp_config.json"


def continue_config_path() -> Path:
    return Path.home() / ".continue" / "config.json"


def cursor_status() -> JsonObject:
    return _mcp_status(cursor_config_path(), app_label="Cursor")


def connect_cursor(*, port: int) -> JsonObject:
    return _mcp_connect(cursor_config_path(), port=port, app_label="Cursor")


def disconnect_cursor() -> JsonObject:
    return _mcp_disconnect(cursor_config_path(), app_label="Cursor")


def windsurf_status() -> JsonObject:
    return _mcp_status(windsurf_config_path(), app_label="Windsurf")


def connect_windsurf(*, port: int) -> JsonObject:
    return _mcp_connect(windsurf_config_path(), port=port, app_label="Windsurf")


def disconnect_windsurf() -> JsonObject:
    return _mcp_disconnect(windsurf_config_path(), app_label="Windsurf")


def continue_status() -> JsonObject:
    path = continue_config_path()
    data = _read_json_dict(path)
    models = data.get("models")
    connected = False
    if isinstance(models, list):
        for entry in models:
            if isinstance(entry, dict) and entry.get("title") == _CONTINUE_TITLE:
                connected = True
                break
    return {
        "connected": connected,
        "available": True,
        "config_path": str(path),
        "paths": {"config": str(path)},
        "update": {
            "state": "ready",
            "changed": False,
            "message": f"Continue.dev config {'connected' if connected else 'ready'}.",
        },
    }


def connect_continue(*, port: int, default_model: str) -> JsonObject:
    path = continue_config_path()
    data = _read_json_dict(path)
    raw_models = data.get("models")
    models: list[object] = []
    if isinstance(raw_models, list):
        models = [
            m
            for m in raw_models
            if not (isinstance(m, dict) and m.get("title") == _CONTINUE_TITLE)
        ]
    entry: dict[str, JsonValue] = {
        "title": _CONTINUE_TITLE,
        "provider": "openai",
        "model": default_model or "auto",
        "apiBase": f"http://127.0.0.1:{port}/v1",
        "apiKey": "uni-claude-local",
    }
    models.insert(0, entry)
    data["models"] = models
    _write_json_dict(path, data)
    return continue_status()


def disconnect_continue() -> JsonObject:
    path = continue_config_path()
    if path.is_file():
        data = _read_json_dict(path)
        raw_models = data.get("models")
        if isinstance(raw_models, list):
            filtered = [
                m
                for m in raw_models
                if not (isinstance(m, dict) and m.get("title") == _CONTINUE_TITLE)
            ]
            if len(filtered) != len(raw_models):
                data["models"] = filtered
                _write_json_dict(path, data)
    return continue_status()

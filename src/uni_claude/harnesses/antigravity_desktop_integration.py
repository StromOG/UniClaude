"""Manage Uni-Claude's connection to the standalone Antigravity Desktop app."""

import json
import os
import shutil
import sys
from collections.abc import Generator
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

from uni_claude.application.model_catalog import ModelCatalog
from uni_claude.config import paths
from uni_claude.core.interprocess_lock import InterprocessFileLock
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.harnesses import antigravity
from uni_claude.harnesses.config_file import atomic_write_text

_MCP_ENTRY_KEY = "uni-claude"
_LABEL_PREFIX = "Uni-Claude: "
_MODEL_PREFIX = "gemini-api://models/"
_NATIVE_TOOLS = "TOOL_FORMATTER_TYPE_NONE"


def config_root() -> Path:
    return Path.home() / ".gemini" / "config"


def settings_path() -> Path:
    return config_root() / "settings.json"


def mcp_config_path() -> Path:
    return config_root() / "mcp_config.json"


def state_path() -> Path:
    return paths.config_dir_path() / "antigravity-desktop-integration.json"


def desktop_app_path() -> Path | None:
    home = Path.home()
    if sys.platform == "win32":
        local_app = Path(os.environ.get("LOCALAPPDATA") or home / "AppData/Local")
        candidate = local_app / "Programs" / "Antigravity" / "Antigravity.exe"
        return candidate if candidate.is_file() else None
    if sys.platform == "darwin":
        candidate = Path("/Applications/Antigravity.app")
        return candidate if candidate.exists() else None
    found = shutil.which("antigravity")
    return Path(found) if found else None


def is_installed() -> bool:
    if desktop_app_path() is not None:
        return True
    home = Path.home()
    if sys.platform == "win32":
        appdata = Path(os.environ.get("APPDATA") or home / "AppData/Roaming")
        if (appdata / "Antigravity").is_dir():
            return True
    return (home / ".gemini" / "antigravity").is_dir()


def _uni_command() -> str:
    found = shutil.which("uni")
    if found:
        return found
    suffix = ".exe" if sys.platform == "win32" else ""
    candidate = Path(sys.executable).parent / f"uni{suffix}"
    return str(candidate) if candidate.is_file() else "uni"


def _unique_object(pairs: list[tuple[str, JsonValue]]) -> JsonObject:
    result: JsonObject = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate Antigravity Desktop configuration key")
        result[key] = value
    return result


def _reject_constant(value: str) -> JsonValue:
    raise ValueError("Nonfinite Antigravity Desktop configuration value")


def _read_json(path: Path) -> JsonObject:
    try:
        source = path.read_text(encoding="utf-8-sig")
    except FileNotFoundError:
        return {}
    if not source.strip():
        return {}
    value: JsonValue = json.loads(
        source, object_pairs_hook=_unique_object, parse_constant=_reject_constant
    )
    if not isinstance(value, dict):
        raise ValueError("Antigravity Desktop configuration must be a JSON object")
    return value


def _write_json(path: Path, before: JsonObject, after: JsonObject) -> bool:
    if before == after:
        return False
    path.parent.mkdir(parents=True, exist_ok=True)
    atomic_write_text(path, json.dumps(after, indent=2, allow_nan=False) + "\n")
    return True


def _custom_models(document: JsonObject) -> JsonObject:
    raw_config = document.get("customModelsConfig", {})
    if not isinstance(raw_config, dict):
        raise ValueError("Antigravity Desktop customModelsConfig must be an object")
    raw_models = raw_config.get("customModels", {})
    if not isinstance(raw_models, dict) or any(
        not isinstance(value, dict) for value in raw_models.values()
    ):
        raise ValueError("Antigravity Desktop customModels must contain model objects")
    return raw_models


def _mcp_servers(document: JsonObject) -> JsonObject:
    raw_servers = document.get("mcpServers", {})
    if not isinstance(raw_servers, dict):
        raise ValueError("Antigravity Desktop mcpServers must be an object")
    return raw_servers


def _owned_model(key: str, value: JsonValue) -> bool:
    if not isinstance(value, dict):
        return False
    label = value.get("label")
    return (
        value.get("modelName") == _MODEL_PREFIX + key
        and value.get("toolFormatterType") == _NATIVE_TOOLS
        and isinstance(label, str)
        and label.startswith(_LABEL_PREFIX)
    )


def _previous_provider(document: JsonObject) -> dict[str, str]:
    if "modelProvider" not in document:
        return {}
    value = document["modelProvider"]
    if not isinstance(value, str):
        raise ValueError("Antigravity Desktop modelProvider must be a string")
    return {"modelProvider": value}


@dataclass(frozen=True)
class _Connection:
    previous_provider: dict[str, str]
    model_keys: frozenset[str]
    wrote_mcp: bool


def _read_state(state: Path) -> _Connection | None:
    if not state.exists():
        return None
    record = _read_json(state)
    raw_keys = record.get("model_keys")
    raw_previous = record.get("previous_provider")
    wrote_mcp = record.get("wrote_mcp", True)
    if (
        not isinstance(raw_keys, list)
        or not all(isinstance(key, str) and key for key in raw_keys)
        or not isinstance(raw_previous, dict)
        or set(raw_previous) - {"modelProvider"}
        or not isinstance(wrote_mcp, bool)
    ):
        raise ValueError("Invalid Antigravity Desktop integration record")
    return _Connection(
        previous_provider=_previous_provider(raw_previous),
        model_keys=frozenset(str(key) for key in raw_keys),
        wrote_mcp=wrote_mcp,
    )


@contextmanager
def _locked(state: Path) -> Generator[None]:
    state.parent.mkdir(parents=True, exist_ok=True)
    lock = InterprocessFileLock(state.with_suffix(".lock"))
    if not lock.acquire(wait=True, timeout=5):
        raise ValueError(
            "Another Uni-Claude process is updating Antigravity Desktop; retry shortly"
        )
    try:
        yield
    finally:
        lock.release()


def _status_payload(
    *,
    settings: Path,
    mcp: Path,
    connected: bool,
    model_count: int,
) -> JsonObject:
    desktop_exe = desktop_app_path()
    paths_map: JsonObject = {
        "settings": str(settings),
        "mcp_config": str(mcp),
    }
    if desktop_exe is not None:
        paths_map["app"] = str(desktop_exe)
    return {
        "connected": connected,
        "available": is_installed(),
        "config_path": str(settings),
        "paths": paths_map,
        "model_count": model_count,
    }


def _mcp_entry(url: str, token: str) -> JsonObject:
    env: JsonObject = {"UNI_CLAUDE_URL": url.rstrip("/")}
    if token:
        env["UNI_CLAUDE_AUTH_TOKEN"] = token
    # Antigravity Desktop validates mcp_config.json strictly without a "type": "stdio" key.
    return {
        "command": _uni_command(),
        "args": ["mcp"],
        "env": env,
    }


def _owned_models_in(document: JsonObject) -> list[str]:
    models = _custom_models(document)
    return [key for key, value in models.items() if _owned_model(key, value)]


def _is_connected(settings_doc: JsonObject, mcp_doc: JsonObject) -> bool:
    owned_models = _owned_models_in(settings_doc)
    servers = _mcp_servers(mcp_doc)
    has_mcp = _MCP_ENTRY_KEY in servers
    return bool(owned_models) and has_mcp


def status() -> JsonObject:
    settings_file = settings_path()
    mcp_file = mcp_config_path()
    settings_doc = _read_json(settings_file)
    mcp_doc = _read_json(mcp_file)
    owned_models = _owned_models_in(settings_doc)
    return _status_payload(
        settings=settings_file,
        mcp=mcp_file,
        connected=_is_connected(settings_doc, mcp_doc),
        model_count=len(owned_models),
    )


def configure(
    url: str,
    token: str,
    catalog: ModelCatalog | None,
    connect: bool | None,
) -> JsonObject:
    """Inspect, connect, or disconnect Uni-Claude inside Antigravity Desktop."""
    settings_file = settings_path()
    mcp_file = mcp_config_path()
    state_file = state_path()

    if connect is None:
        return status()

    with _locked(state_file):
        settings_doc = _read_json(settings_file)
        mcp_doc = _read_json(mcp_file)
        existing_state = _read_state(state_file)

        if connect:
            if catalog is None or not catalog.models:
                raise ValueError(
                    "Antigravity Desktop requires at least one routable Uni-Claude model"
                )
            overlay = antigravity.session_settings(catalog)
            raw_overlay_config = overlay["customModelsConfig"]
            assert isinstance(raw_overlay_config, dict)
            new_owned = raw_overlay_config["customModels"]
            assert isinstance(new_owned, dict)

            existing_models = _custom_models(settings_doc)
            retained = {
                key: value
                for key, value in existing_models.items()
                if not _owned_model(key, value)
                and (existing_state is None or key not in existing_state.model_keys)
            }
            merged_models: JsonObject = {**retained, **new_owned}

            previous_provider = (
                existing_state.previous_provider
                if existing_state is not None
                else _previous_provider(settings_doc)
            )
            if settings_doc.get("modelProvider") == "gemini" and existing_state is None:
                previous_provider = {"modelProvider": "gemini"}

            next_settings = dict(settings_doc)
            raw_config = settings_doc.get("customModelsConfig", {})
            next_config = dict(raw_config) if isinstance(raw_config, dict) else {}
            next_config["customModels"] = merged_models
            next_settings["modelProvider"] = "gemini"
            next_settings["customModelsConfig"] = next_config

            next_mcp = dict(mcp_doc)
            next_servers = dict(_mcp_servers(mcp_doc))
            next_servers[_MCP_ENTRY_KEY] = _mcp_entry(url, token)
            next_mcp["mcpServers"] = next_servers

            _write_json(settings_file, settings_doc, next_settings)
            _write_json(mcp_file, mcp_doc, next_mcp)

            state_payload: JsonObject = {
                "settings_path": str(settings_file),
                "mcp_config_path": str(mcp_file),
                "previous_provider": dict(previous_provider),
                "model_keys": sorted(new_owned.keys()),
                "wrote_mcp": True,
                "proxy_url": url.rstrip("/"),
            }
            atomic_write_text(
                state_file, json.dumps(state_payload, indent=2, allow_nan=False) + "\n"
            )
            return _status_payload(
                settings=settings_file,
                mcp=mcp_file,
                connected=True,
                model_count=len(new_owned),
            )

        # Disconnect: remove only Uni-Claude-owned entries and restore previous provider.
        existing_models = _custom_models(settings_doc)
        tracked_keys = (
            existing_state.model_keys if existing_state is not None else frozenset()
        )
        retained = {
            key: value
            for key, value in existing_models.items()
            if not _owned_model(key, value) and key not in tracked_keys
        }
        next_settings = dict(settings_doc)
        if retained != existing_models:
            raw_config = settings_doc.get("customModelsConfig", {})
            next_config = dict(raw_config) if isinstance(raw_config, dict) else {}
            if retained:
                next_config["customModels"] = retained
            else:
                next_config.pop("customModels", None)
            if next_config:
                next_settings["customModelsConfig"] = next_config
            else:
                next_settings.pop("customModelsConfig", None)

        if next_settings.get("modelProvider") == "gemini" and existing_state is not None:
            next_settings.pop("modelProvider", None)
            next_settings.update(existing_state.previous_provider)

        next_mcp = dict(mcp_doc)
        existing_servers = _mcp_servers(mcp_doc)
        if _MCP_ENTRY_KEY in existing_servers:
            next_servers = {
                key: value
                for key, value in existing_servers.items()
                if key != _MCP_ENTRY_KEY
            }
            next_mcp["mcpServers"] = next_servers

        _write_json(settings_file, settings_doc, next_settings)
        _write_json(mcp_file, mcp_doc, next_mcp)
        if state_file.exists():
            state_file.unlink()

        return _status_payload(
            settings=settings_file,
            mcp=mcp_file,
            connected=False,
            model_count=0,
        )


def refresh_connected(url: str, token: str, catalog: ModelCatalog) -> bool:
    """Re-sync settings and MCP config if Antigravity Desktop is currently connected."""
    settings_file = settings_path()
    mcp_file = mcp_config_path()
    state_file = state_path()
    if not state_file.exists():
        return False

    before_settings = _read_json(settings_file)
    before_mcp = _read_json(mcp_file)
    if not _is_connected(before_settings, before_mcp):
        return False

    configure(url, token, catalog, True)
    after_settings = _read_json(settings_file)
    after_mcp = _read_json(mcp_file)
    return before_settings != after_settings or before_mcp != after_mcp

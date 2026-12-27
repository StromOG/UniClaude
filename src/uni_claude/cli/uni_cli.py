"""Unified terminal CLI for Uni-Claude (`uni` / `uni-claude`)."""

import argparse
import getpass
import json
import os
import shutil
import subprocess
import sys
import time
from collections.abc import Callable, Mapping, Sequence
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request

from uni_claude.cli.local_http import open_local_request
from uni_claude.config.api_keys import (
    api_key_values,
    encode_api_keys,
    normalize_api_keys,
)
from uni_claude.config.env_files import dotenv_values_from_file
from uni_claude.config.env_migrations import render_managed_config, secret_env_keys
from uni_claude.config.loader import (
    ManagedConfigStore,
    clear_settings_cache,
    compose_settings_snapshot,
    get_settings,
)
from uni_claude.config.model_refs import parse_provider_type
from uni_claude.config.paths import (
    managed_env_path,
    server_log_path,
    server_owner_lock_path,
)
from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.config.server_urls import local_admin_url, local_proxy_root_url
from uni_claude.config.settings import Settings, env_setting, settings_env_keys
from uni_claude.config.smart_key_setup import (
    detect_api_key_candidates,
    recommended_model_for_provider,
)
from uni_claude.core.diagnostics import redact_sensitive_error_text
from uni_claude.core.interprocess_lock import InterprocessFileLock
from uni_claude.core.json_types import JsonObject, load_json_value
from uni_claude.core.smart_routing import SmartRoutingStrategy
from uni_claude.core.version import package_version

HARNESS_NAMES: tuple[str, ...] = (
    "claude",
    "codex",
    "pi",
    "opencode",
    "cline",
    "hermes",
    "dsh",
    "grok",
    "muse",
    "agy",
    "aider",
)

_LOG_LEVEL_ORDER = {
    "TRACE": 5,
    "DEBUG": 10,
    "INFO": 20,
    "SUCCESS": 25,
    "WARNING": 30,
    "ERROR": 40,
    "CRITICAL": 50,
}


class _ServeArgs(argparse.Namespace):
    host: str | None
    port: int | None
    no_browser: bool
    daemon: bool


class _StatusArgs(argparse.Namespace):
    json: bool


class _StopArgs(argparse.Namespace):
    timeout: float


class _RestartArgs(argparse.Namespace):
    no_browser: bool


class _LogsArgs(argparse.Namespace):
    lines: int
    follow: bool
    level: str | None
    raw: bool


class _ModelsArgs(argparse.Namespace):
    refresh: bool
    query: str
    json: bool


class _ModelsSetArgs(argparse.Namespace):
    model_ref: str


class _ConfigArgs(argparse.Namespace):
    action: str | None
    key: str | None
    raw: bool
    value: str | None
    include_secrets: bool
    output: Path | None
    file: Path | None


class _SetupArgs(argparse.Namespace):
    api_key: str | None
    provider: str | None
    strategy: str
    default: bool
    no_smart: bool
    serve: bool


def _supports_color() -> bool:
    return sys.stdout.isatty() and os.environ.get("NO_COLOR") is None


def _style(text: str, code: str) -> str:
    if not _supports_color():
        return text
    return f"\033[{code}m{text}\033[0m"


def _local_json(
    settings: Settings,
    path: str,
    *,
    method: str = "GET",
    payload: JsonObject | None = None,
    timeout: float = 3.0,
) -> JsonObject:
    url = f"{local_proxy_root_url(settings).rstrip('/')}{path}"
    data = (
        json.dumps(payload, ensure_ascii=False).encode("utf-8")
        if payload is not None
        else None
    )
    headers = {"Content-Type": "application/json"} if data is not None else {}
    request = Request(url, data=data, headers=headers, method=method)
    with open_local_request(request, timeout=timeout) as response:
        parsed = load_json_value(response.read().decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected JSON object from {path}")
    return parsed


def _server_running_via_lock() -> bool:
    lock = InterprocessFileLock(server_owner_lock_path())
    try:
        acquired = lock.acquire()
    except OSError:
        return False
    if acquired:
        lock.release()
    return not acquired


def _format_uptime(seconds: float) -> str:
    total = int(max(0.0, seconds))
    days, rem = divmod(total, 86400)
    hours, rem = divmod(rem, 3600)
    minutes, secs = divmod(rem, 60)
    if days:
        return f"{days}d {hours}h {minutes}m"
    if hours:
        return f"{hours}h {minutes}m {secs}s"
    if minutes:
        return f"{minutes}m {secs}s"
    return f"{secs}s"


def _cmd_serve(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="uni serve",
        description="Start the Uni-Claude proxy and Admin server.",
    )
    parser.add_argument("--host", help="Bind host override (for example 127.0.0.1)")
    parser.add_argument("--port", type=int, help="Bind port override")
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not open the Admin UI automatically on startup.",
    )
    parser.add_argument(
        "--daemon",
        action="store_true",
        help="Start Uni-Claude in the background and exit once healthy.",
    )
    args = _ServeArgs()
    parser.parse_args(list(argv), namespace=args)
    if args.host:
        os.environ["HOST"] = args.host
    if args.port is not None:
        os.environ["PORT"] = str(args.port)
    if args.no_browser:
        os.environ["UNI_CLAUDE_OPEN_BROWSER"] = "false"
    clear_settings_cache()

    if args.daemon:
        from uni_claude.cli.launchers.common import ensure_proxy_available

        settings = get_settings()
        proxy_url = local_proxy_root_url(settings)
        error = ensure_proxy_available(proxy_url, env=os.environ)
        if error:
            print(error, file=sys.stderr)
            return 1
        print(f"Uni-Claude is running at {local_admin_url(settings)}")
        return 0

    from uni_claude.cli.commands import serve as run_server

    run_server(
        console_logging=True,
        open_admin_browser=False if args.no_browser else None,
    )
    return 0


def _cmd_status(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="uni status",
        description="Show Uni-Claude server health, model, and provider summary.",
    )
    parser.add_argument("--json", action="store_true", help="Output JSON.")
    args = _StatusArgs()
    parser.parse_args(list(argv), namespace=args)

    settings = get_settings()
    admin_url = local_admin_url(settings)
    proxy_url = local_proxy_root_url(settings)
    summary: JsonObject | None = None
    try:
        summary = _local_json(settings, "/admin/api/diagnostics/summary", timeout=2.0)
    except HTTPError as exc:
        if exc.code == 404:
            try:
                summary = _local_json(settings, "/admin/api/status", timeout=2.0)
            except HTTPError, URLError, OSError, ValueError:
                summary = None
        else:
            summary = None
    except URLError, OSError, ValueError:
        summary = None

    running = summary is not None and summary.get("status") in {"running", "stopping"}
    if args.json:
        payload: JsonObject = (
            summary
            if summary is not None
            else {
                "status": "starting" if _server_running_via_lock() else "stopped",
                "version": package_version(),
                "host": settings.host,
                "port": settings.port,
                "admin_url": admin_url,
                "proxy_url": proxy_url,
                "model": settings.model,
            }
        )
        print(json.dumps(payload, indent=2, ensure_ascii=False))
        return 0 if running else 1

    if not running:
        state = "Starting" if _server_running_via_lock() else "Stopped"
        badge = _style(state, "33" if state == "Starting" else "31")
        print(f"Uni-Claude:  {badge}")
        print(f"Version:     {package_version()}")
        print(f"Configured:  {admin_url}")
        print(f"Model:       {settings.model}")
        print("Start with:  uni serve  (or uni serve --daemon)")
        return 1

    assert summary is not None
    state_text = str(summary.get("status", "running")).capitalize()
    badge = _style(state_text, "32" if state_text == "Running" else "33")
    print(f"Uni-Claude:  {badge} (v{summary.get('version', package_version())})")
    print(f"Admin UI:    {summary.get('admin_url', admin_url)}")
    print(f"Proxy URL:   {proxy_url}")
    if "pid" in summary:
        uptime = summary.get("uptime_seconds")
        uptime_text = (
            _format_uptime(float(uptime)) if isinstance(uptime, (int, float)) else "-"
        )
        print(f"Process:     PID {summary['pid']} · uptime {uptime_text}")
    print(f"Model:       {summary.get('model', settings.model)}")
    if "providers_configured" in summary:
        print(
            f"Providers:   {summary['providers_configured']} configured"
            f" / {summary.get('providers_total', '?')} built-in"
            f" · {summary.get('custom_providers', 0)} custom"
            f" · {summary.get('cached_models_total', 0)} models"
        )
    if "active_leases" in summary:
        episodes = summary.get("active_episodes")
        ep_count = len(episodes) if isinstance(episodes, list) else 0
        print(
            f"Traffic:     {summary['active_leases']} active request(s) · {ep_count} recovery episode(s)"
        )
    return 0


def _cmd_stop(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="uni stop",
        description="Gracefully stop the running Uni-Claude server.",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=10.0,
        help="Seconds to wait for shutdown (default: 10).",
    )
    args = _StopArgs()
    parser.parse_args(list(argv), namespace=args)
    settings = get_settings()

    try:
        response = _local_json(
            settings, "/admin/api/server/stop", method="POST", payload={}, timeout=2.0
        )
    except HTTPError, URLError, OSError, ValueError:
        if not _server_running_via_lock():
            print("Uni-Claude is not running.")
            return 0
        print(
            "Could not reach the running Uni-Claude server control endpoint. "
            "If running in a terminal, press Ctrl+C; if running as tray app, quit from the tray.",
            file=sys.stderr,
        )
        return 1

    if not response.get("accepted"):
        print(
            str(response.get("message") or "Server rejected stop request."),
            file=sys.stderr,
        )
        return 1

    deadline = time.monotonic() + max(1.0, args.timeout)
    while time.monotonic() < deadline:
        try:
            _local_json(settings, "/health", timeout=0.5)
        except HTTPError, URLError, OSError, ValueError:
            if not _server_running_via_lock():
                print("Uni-Claude stopped.")
                return 0
        time.sleep(0.2)
    print("Stop requested, but Uni-Claude is still shutting down.", file=sys.stderr)
    return 1


def _cmd_restart(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="uni restart",
        description="Restart the running Uni-Claude server (or start it in the background).",
    )
    parser.add_argument(
        "--no-browser",
        action="store_true",
        help="Do not open the Admin UI if starting fresh.",
    )
    args = _RestartArgs()
    parser.parse_args(list(argv), namespace=args)
    if args.no_browser:
        os.environ["UNI_CLAUDE_OPEN_BROWSER"] = "false"
        clear_settings_cache()

    settings = get_settings()
    try:
        previous = _local_json(settings, "/admin/api/status", timeout=2.0)
    except HTTPError, URLError, OSError, ValueError:
        previous = None

    if previous is None:
        return _cmd_serve(["--daemon", *(["--no-browser"] if args.no_browser else [])])

    previous_id = str(previous.get("instance_id", ""))
    try:
        response = _local_json(
            settings,
            "/admin/api/server/restart",
            method="POST",
            payload={},
            timeout=3.0,
        )
    except (HTTPError, URLError, OSError, ValueError) as exc:
        print(f"Could not request restart: {exc}", file=sys.stderr)
        return 1

    if not response.get("accepted"):
        print(
            str(response.get("message") or "Server restart is unavailable."),
            file=sys.stderr,
        )
        return 1

    deadline = time.monotonic() + 30.0
    while time.monotonic() < deadline:
        try:
            current = _local_json(settings, "/admin/api/status", timeout=1.5)
            if (
                current.get("status") == "running"
                and isinstance(current.get("instance_id"), str)
                and current["instance_id"] != previous_id
            ):
                print(f"Uni-Claude restarted at {local_admin_url(settings)}")
                return 0
        except HTTPError, URLError, OSError, ValueError:
            pass
        time.sleep(0.25)
    print("Restart requested, waiting for readiness timed out.", file=sys.stderr)
    return 1


def _format_log_line(raw_line: str, *, min_severity: int, raw: bool) -> str | None:
    stripped = raw_line.strip()
    if not stripped:
        return None
    if raw:
        return redact_sensitive_error_text(stripped)
    try:
        parsed = load_json_value(stripped)
    except ValueError:
        return redact_sensitive_error_text(stripped)
    if not isinstance(parsed, dict):
        return redact_sensitive_error_text(stripped)
    record = parsed.get("record")
    if not isinstance(record, dict):
        return redact_sensitive_error_text(stripped)
    level_obj = record.get("level")
    level = (
        str(level_obj.get("name", "INFO")).upper()
        if isinstance(level_obj, dict)
        else "INFO"
    )
    if min_severity and _LOG_LEVEL_ORDER.get(level, 20) < min_severity:
        return None
    time_obj = record.get("time")
    timestamp = str(time_obj.get("repr", ""))[:19] if isinstance(time_obj, dict) else ""
    message = record.get("message")
    text = message if isinstance(message, str) else stripped
    text = redact_sensitive_error_text(text)
    level_color = {
        "ERROR": "31",
        "CRITICAL": "31",
        "WARNING": "33",
        "INFO": "36",
        "DEBUG": "90",
    }.get(level, "0")
    return f"{timestamp} {_style(f'[{level}]', level_color)} {text}"


def _cmd_logs(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="uni logs",
        description="View or tail Uni-Claude server logs.",
    )
    parser.add_argument("-n", "--lines", type=int, default=50, help="Number of lines.")
    parser.add_argument(
        "-f", "--follow", action="store_true", help="Follow new entries."
    )
    parser.add_argument("--level", help="Minimum level (DEBUG, INFO, WARNING, ERROR).")
    parser.add_argument("--raw", action="store_true", help="Print raw JSON lines.")
    args = _LogsArgs()
    parser.parse_args(list(argv), namespace=args)

    log_path = Path(os.getenv("LOG_FILE", server_log_path()))
    if not log_path.is_file():
        print(f"No log file found yet at {log_path}")
        return 0

    min_severity = _LOG_LEVEL_ORDER.get((args.level or "").upper(), 0)
    with log_path.open("r", encoding="utf-8", errors="replace") as handle:
        all_lines = handle.readlines()
        rendered = [
            formatted
            for line in all_lines
            if (
                formatted := _format_log_line(
                    line, min_severity=min_severity, raw=args.raw
                )
            )
            is not None
        ]
        for line in rendered[-max(1, args.lines) :]:
            print(line)
        if not args.follow:
            return 0
        try:
            while True:
                line = handle.readline()
                if not line:
                    time.sleep(0.25)
                    continue
                formatted = _format_log_line(
                    line, min_severity=min_severity, raw=args.raw
                )
                if formatted is not None:
                    print(formatted, flush=True)
        except KeyboardInterrupt:
            return 0


def _cmd_models(argv: Sequence[str]) -> int:
    if argv and argv[0] == "set":
        parser = argparse.ArgumentParser(
            prog="uni models set",
            description="Set the default provider/model in managed configuration.",
        )
        parser.add_argument("model_ref", help="Target model in provider/model format.")
        set_args = _ModelsSetArgs()
        parser.parse_args(list(argv[1:]), namespace=set_args)
        return _set_config_value("MODEL", set_args.model_ref)

    parser = argparse.ArgumentParser(
        prog="uni models",
        description="List available models from the running Uni-Claude server.",
    )
    parser.add_argument(
        "--refresh", action="store_true", help="Force provider refresh."
    )
    parser.add_argument("--filter", dest="query", default="", help="Substring filter.")
    parser.add_argument("--json", action="store_true", help="Output JSON.")
    args = _ModelsArgs()
    parser.parse_args(list(argv), namespace=args)

    settings = get_settings()
    try:
        payload = (
            _local_json(
                settings,
                "/admin/api/models/refresh",
                method="POST",
                payload={},
                timeout=30.0,
            )
            if args.refresh
            else _local_json(settings, "/admin/api/models", timeout=5.0)
        )
    except (HTTPError, URLError, OSError, ValueError) as exc:
        print(
            f"Could not query models from {local_proxy_root_url(settings)}: {exc}\n"
            "Start the server first with: uni serve --daemon",
            file=sys.stderr,
        )
        return 1

    raw_models = payload.get("models")
    models = (
        [item for item in raw_models if isinstance(item, str)]
        if isinstance(raw_models, list)
        else []
    )
    query = args.query.strip().casefold()
    if query:
        models = [item for item in models if query in item.casefold()]

    if args.json:
        print(
            json.dumps(
                {"default": settings.model, "models": models},
                indent=2,
                ensure_ascii=False,
            )
        )
        return 0

    print(f"Default model: {_style(settings.model, '32')}")
    print(f"Available ({len(models)}):")
    for model_ref in models:
        marker = "*" if model_ref == settings.model else " "
        print(f" {marker} {model_ref}")
    return 0


def _set_config_value(key: str, value: str) -> int:
    normalized_key = key.strip()
    if normalized_key not in settings_env_keys():
        print(f"Unknown configuration key: {normalized_key}", file=sys.stderr)
        return 2
    store = ManagedConfigStore()
    store.initialize()
    snapshot = store.read()
    next_managed = dict(snapshot.managed)
    if value == "":
        next_managed.pop(normalized_key, None)
    else:
        next_managed[normalized_key] = value
    compose_settings_snapshot(next_managed, snapshot.process)
    settings = get_settings()
    try:
        result = _local_json(
            settings,
            "/admin/api/config/apply",
            method="POST",
            payload={"values": {normalized_key: value if value != "" else None}},
            timeout=10.0,
        )
        if result.get("applied"):
            print(f"Applied {normalized_key} (live server updated).")
            return 0
    except HTTPError, URLError, OSError, ValueError:
        pass
    store.commit(next_managed, expected=snapshot)
    clear_settings_cache()
    print(f"Saved {normalized_key} to {store.path}.")
    return 0


def _cmd_config(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="uni config",
        description="Inspect and update Uni-Claude configuration safely.",
    )
    sub = parser.add_subparsers(dest="action")
    sub.add_parser("path", help="Print the managed .env file path.")
    sub.add_parser("show", help="Print managed settings with secrets masked.")
    get_p = sub.add_parser("get", help="Print one effective setting.")
    get_p.add_argument("key")
    get_p.add_argument("--raw", action="store_true", help="Do not mask secrets.")
    set_p = sub.add_parser("set", help="Validate and save one setting.")
    set_p.add_argument("key")
    set_p.add_argument("value")
    export_p = sub.add_parser("export", help="Export managed settings as JSON.")
    export_p.add_argument("--include-secrets", action="store_true")
    export_p.add_argument("-o", "--output", type=Path)
    import_p = sub.add_parser("import", help="Import settings from JSON or .env.")
    import_p.add_argument("file", type=Path)

    args = _ConfigArgs(
        action=None,
        key=None,
        raw=False,
        value=None,
        include_secrets=False,
        output=None,
        file=None,
    )
    parser.parse_args(list(argv), namespace=args)
    action = args.action or "show"

    if action == "path":
        print(managed_env_path())
        return 0

    store = ManagedConfigStore()
    store.initialize()
    snapshot = store.read()
    secrets = secret_env_keys()

    if action == "show":
        print(render_managed_config(snapshot.managed, mask_secrets=True), end="")
        return 0

    if action == "get":
        assert args.key is not None
        key = args.key.strip()
        if key not in settings_env_keys():
            print(f"Unknown configuration key: {key}", file=sys.stderr)
            return 2
        if key in secrets and not args.raw:
            configured = key in snapshot.managed or key in snapshot.process
            print("********" if configured else "")
            return 0
        val = env_setting(snapshot.settings, key)
        print("" if val is None else val)
        return 0

    if action == "set":
        assert args.key is not None and args.value is not None
        try:
            return _set_config_value(args.key, args.value)
        except Exception as exc:
            print(f"Invalid setting: {exc}", file=sys.stderr)
            return 1

    if action == "export":
        exported = {
            k: ("********" if not args.include_secrets and k in secrets else v)
            for k, v in sorted(snapshot.managed.items())
        }
        body = json.dumps({"values": exported}, indent=2, ensure_ascii=False) + "\n"
        if args.output is not None:
            args.output.write_text(body, encoding="utf-8")
            print(f"Exported configuration to {args.output}")
        else:
            sys.stdout.write(body)
        return 0

    if action == "import":
        assert args.file is not None
        source_path = args.file
        if not source_path.is_file():
            print(f"File not found: {source_path}", file=sys.stderr)
            return 1
        if source_path.suffix.lower() == ".json":
            raw_json = load_json_value(source_path.read_text(encoding="utf-8"))
            if not isinstance(raw_json, dict):
                print("Import JSON must be an object.", file=sys.stderr)
                return 1
            raw_values = raw_json.get("values", raw_json)
            if not isinstance(raw_values, dict):
                print("Import JSON 'values' must be an object.", file=sys.stderr)
                return 1
            imported_map = {
                k: v
                for k, v in raw_values.items()
                if isinstance(k, str) and isinstance(v, str) and v != "********"
            }
        else:
            imported_map = dotenv_values_from_file(source_path)

        recognized = settings_env_keys()
        filtered = {k: v for k, v in imported_map.items() if k in recognized}
        if not filtered:
            print("No recognized settings found to import.", file=sys.stderr)
            return 1
        next_managed = dict(snapshot.managed)
        next_managed.update(filtered)
        compose_settings_snapshot(next_managed, snapshot.process)
        store.commit(next_managed, expected=snapshot)
        clear_settings_cache()
        print(f"Imported {len(filtered)} setting(s) into {store.path}.")
        return 0

    return 0


def _apply_offline_smart_key(
    raw_key: str,
    *,
    provider_id: str | None,
    set_default_model: bool,
    enable_smart: bool,
    strategy: str,
) -> int:
    detection = detect_api_key_candidates(raw_key)
    cleaned = detection.normalized_key
    if not cleaned:
        print("Error: empty API key.", file=sys.stderr)
        return 1
    chosen_pid = provider_id or (
        detection.primary.provider_id if detection.primary else None
    )
    if chosen_pid is None:
        print(
            "Could not auto-detect provider format. Pass `--provider <id>` cleanly.",
            file=sys.stderr,
        )
        return 1
    descriptor = PROVIDER_CATALOG.get(chosen_pid)
    if descriptor is None or descriptor.credential_env is None:
        print(f"Unknown key provider: {chosen_pid}", file=sys.stderr)
        return 1

    store = ManagedConfigStore()
    store.initialize()
    snapshot = store.read()
    managed = dict(snapshot.managed)
    existing = list(
        api_key_values(normalize_api_keys(managed.get(descriptor.credential_env)))
    )
    if cleaned not in existing:
        existing.append(cleaned)
    encoded = encode_api_keys(normalize_api_keys(existing))
    if encoded is not None:
        managed[descriptor.credential_env] = encoded
    if enable_smart:
        managed["SMART_AUTO_KEY_ROTATION"] = "true"
        managed["SMART_ROUTING_STRATEGY"] = strategy
        configured_other = any(
            pid != chosen_pid and bool(cfg.api_keys)
            for pid, cfg in snapshot.settings.providers.items()
        )
        if configured_other:
            managed["SMART_CROSS_PROVIDER_FAILOVER"] = "true"

    recommended = recommended_model_for_provider(chosen_pid)
    cur_pid = parse_provider_type(snapshot.settings.model)
    cur_has_keys = bool(snapshot.settings.providers[cur_pid].api_keys)
    if recommended is not None and (set_default_model or not cur_has_keys):
        managed["MODEL"] = f"{chosen_pid}/{recommended}"

    compose_settings_snapshot(managed, snapshot.process)
    store.commit(managed)
    clear_settings_cache()

    print(
        f"{_style('✓', '32')} Added key {detection.masked_preview} -> "
        f"{descriptor.display_name} ({descriptor.credential_env}, Key #{len(existing)})"
    )
    if recommended is not None:
        print(f"  Model: {managed.get('MODEL', snapshot.settings.model)}")
    if enable_smart:
        print(
            f"  Smart routing: {strategy} · auto key rotation ON"
            + (
                " · cross-provider failover ON"
                if managed.get("SMART_CROSS_PROVIDER_FAILOVER") == "true"
                else ""
            )
        )
    return 0


def _cmd_setup(argv: Sequence[str]) -> int:
    parser = argparse.ArgumentParser(
        prog="uni setup",
        description="One-paste smart API key & routing setup for Uni-Claude.",
    )
    parser.add_argument(
        "--key",
        dest="api_key",
        help="API key to auto-detect and configure (prompts securely if omitted).",
    )
    parser.add_argument(
        "--provider",
        help="Optional provider ID override when pasting a generic key.",
    )
    parser.add_argument(
        "--strategy",
        default=SmartRoutingStrategy.BALANCED.value,
        choices=[s.value for s in SmartRoutingStrategy],
        help="Smart routing strategy.",
    )
    parser.add_argument(
        "--default",
        action="store_true",
        help="Promote the detected provider's recommended model as default.",
    )
    parser.add_argument(
        "--no-smart",
        action="store_true",
        help="Do not auto-enable smart key/provider failover flags.",
    )
    parser.add_argument(
        "--serve",
        action="store_true",
        help="Start `uni serve` after configuring the key.",
    )
    args = _SetupArgs()
    parser.parse_args(list(argv), namespace=args)

    store = ManagedConfigStore()
    store.initialize()
    clear_settings_cache()

    raw_key = args.api_key
    if not raw_key:
        if sys.stdin.isatty():
            raw_key = getpass.getpass("Paste any API key (hidden, Enter to skip): ")
        else:
            raw_key = sys.stdin.readline().strip()

    exit_code = 0
    if raw_key and raw_key.strip():
        settings = get_settings()
        live_done = False
        try:
            response = _local_json(
                settings,
                "/admin/api/keys/smart-setup",
                method="POST",
                payload={
                    "api_key": raw_key.strip(),
                    "provider_id": args.provider,
                    "set_default_model": args.default,
                    "enable_smart_routing": not args.no_smart,
                    "strategy": args.strategy,
                },
                timeout=8.0,
            )
            if response.get("applied"):
                print(
                    f"{_style('✓', '32')} Added key {response.get('masked_preview', '')} -> "
                    f"{response.get('display_name', '')} (Key #{response.get('key_number', 1)})"
                )
                print(
                    f"  Default model: {response.get('default_model', settings.model)}"
                )
                live_done = True
            else:
                print(
                    f"Setup failed: {response.get('error', 'Unknown error')}",
                    file=sys.stderr,
                )
                exit_code = 1
                live_done = True
        except HTTPError, URLError, OSError, ValueError:
            live_done = False

        if not live_done:
            exit_code = _apply_offline_smart_key(
                raw_key,
                provider_id=args.provider,
                set_default_model=args.default,
                enable_smart=not args.no_smart,
                strategy=args.strategy,
            )
    else:
        print(f"Managed config ready at {managed_env_path()}")

    if exit_code == 0 and args.serve:
        return _cmd_serve([])
    return exit_code


def _cmd_keys(argv: Sequence[str]) -> int:
    if argv and argv[0] == "list":
        from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

        return handle_cli_simple_slash("/uni-keys", argv[1:])
    if argv and argv[0] == "add":
        key_argv = (
            [f"--key={argv[1]}", *argv[2:]]
            if len(argv) > 1 and not argv[1].startswith("-")
            else list(argv[1:])
        )
        return _cmd_setup(key_argv)
    return _cmd_setup(argv)


def _cmd_model(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_model

    return handle_cli_model(argv)


def _cmd_cmd(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_cmd

    return handle_cli_cmd(argv)


def _cmd_quota(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-quota", argv)


def _cmd_usage(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-usage", argv)


def _cmd_limits(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-limits", argv)


def _cmd_cost(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-cost", argv)


def _cmd_alias(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-alias", argv)


def _cmd_provider(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-provider", argv)


def _cmd_alerts(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-alerts", argv)


def _cmd_history(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-history", argv)


def _cmd_switch(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-switch", argv)


def _cmd_tier(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-tier", argv)


def _cmd_fallback(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-fallback", argv)


def _cmd_effort(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-effort", argv)


def _cmd_routing(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-routing", argv)


def _cmd_test(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-test", argv)


def _cmd_backup(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-backup", argv)


def _cmd_restore(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-restore", argv)


def _cmd_shims(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-shims", argv)


def _cmd_settings(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-settings", argv)


def _cmd_reset(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-reset", argv)


def _cmd_sync(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_simple_slash

    return handle_cli_simple_slash("/uni-sync", argv)


def _cmd_commands(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_commands

    return handle_cli_commands(argv)


def _cmd_autostart(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_autostart

    return handle_cli_autostart(argv)


def _cmd_mcp(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_mcp

    return handle_cli_mcp(argv)


def _cmd_shell(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_shell

    return handle_cli_shell(argv)


def _cmd_shim(argv: Sequence[str]) -> int:
    from uni_claude.cli.ecosystem_cli import handle_cli_shim

    return handle_cli_shim(argv, launch_harness=_launch_harness)


def _cmd_update(_argv: Sequence[str]) -> int:
    name = "uc-update.cmd" if sys.platform == "win32" else "uc-update"
    sibling = Path(sys.executable).parent / name
    cmd_path = (
        str(sibling)
        if sibling.is_file()
        else shutil.which(name)
        or str(Path(__file__).resolve().parents[3] / "scripts" / "update" / name)
    )
    if not Path(cmd_path).is_file():
        print(f"Could not locate {name}.", file=sys.stderr)
        return 1
    completed = subprocess.run([cmd_path], check=False)
    return completed.returncode


def _resolve_launcher(harness: str) -> Callable[[Sequence[str] | None], None] | None:
    if harness == "claude":
        from uni_claude.cli.launchers.claude import launch

        return launch
    if harness == "codex":
        from uni_claude.cli.launchers.codex import launch

        return launch
    if harness == "pi":
        from uni_claude.cli.launchers.pi import launch

        return launch
    if harness == "opencode":
        from uni_claude.cli.launchers.opencode import launch

        return launch
    if harness == "cline":
        from uni_claude.cli.launchers.cline import launch

        return launch
    if harness == "hermes":
        from uni_claude.cli.launchers.hermes import launch

        return launch
    if harness == "dsh":
        from uni_claude.cli.launchers.dsh import launch

        return launch
    if harness == "grok":
        from uni_claude.cli.launchers.grok import launch

        return launch
    if harness == "muse":
        from uni_claude.cli.launchers.muse import launch

        return launch
    if harness == "agy":
        from uni_claude.cli.launchers.agy import launch

        return launch
    if harness == "aider":
        from uni_claude.cli.launchers.aider import launch

        return launch
    return None


def _launch_harness(harness: str, argv: Sequence[str]) -> int:
    if harness == "cursor":
        from uni_claude.cli.autostart import resolve_real_binary_excluding_shims

        cursor_bin = resolve_real_binary_excluding_shims("cursor")
        if cursor_bin is None:
            print("Could not find Cursor CLI binary on PATH.", file=sys.stderr)
            return 127
        completed = subprocess.run([cursor_bin, *argv], check=False)
        return completed.returncode
    launcher = _resolve_launcher(harness)
    if launcher is None:
        supported = ", ".join(HARNESS_NAMES)
        print(
            f"Unknown harness {harness!r}. Supported: {supported}",
            file=sys.stderr,
        )
        return 2
    launcher(list(argv))
    return 0


def _help_text() -> str:
    harnesses = ", ".join(HARNESS_NAMES)
    return (
        f"Uni-Claude v{package_version()}\n\n"
        "Usage:\n"
        "  uni <command> [options]\n"
        "  uni <harness> [harness-args...]\n\n"
        "Server & Runtime:\n"
        "  serve       Start the Uni-Claude proxy and Admin UI (--host, --port, --no-browser, --daemon)\n"
        "  status      Show live server health, uptime, model, and provider counts (--json)\n"
        "  stop        Gracefully stop the running server\n"
        "  restart     Restart the running server (or start in background)\n"
        "  logs        View or tail server logs (-n, -f, --level, --raw)\n"
        "  desktop     Launch the native system-tray desktop app\n\n"
        "Models & Configuration:\n"
        "  setup       One-paste smart API key & routing onboarding (--key, --serve)\n"
        "  keys        Manage API keys (`uni keys list`, `uni keys add <KEY>`)\n"
        "  model       Switch/pick active model (`list`, `use <target>`, `auto`, `previous`, `profile`)\n"
        "  models      List available models (--refresh, --filter) or 'models set <provider/model>'\n"
        "  alias       Manage persistent model aliases (`list`, `add`, `remove`, `set-default`)\n"
        "  quota       Show pooled API quota across all providers/keys (`sync`)\n"
        "  usage       Token, request & cost usage breakdown (`usage`, `limits`, `cost`)\n"
        "  provider    Inspect/filter configured providers\n"
        "  alerts      Configure quota threshold & cooldown alerts\n"
        "  history     Show model-switch history\n"
        "  config      Manage config (path, show, get, set, export, import)\n"
        "  doctor      Print and copy diagnostic report (--disconnect-integrations)\n"
        "  update      Update Uni-Claude to the latest release\n\n"
        "Ecosystem & Automation:\n"
        "  commands    Install/manage Claude Code slash commands & MCP (`install|uninstall|status`)\n"
        "  autostart   Silent background login & targeted harness shims (`enable|disable|toggle`)\n"
        "  cmd         Execute any `/uni-*` command directly (`uni cmd '/um fast'`)\n"
        "  mcp         Run stdio MCP JSON-RPC 2.0 server\n"
        "  shell       Print PowerShell/Bash/Zsh completions & PATH shims\n\n"
        "Harnesses (also available as uc-<harness>):\n"
        f"  run <name>  Launch any harness ({harnesses})\n"
    )


def main(argv: Sequence[str] | None = None) -> None:
    args = list(sys.argv[1:] if argv is None else argv)
    if not args or args[0] in {"-h", "--help", "help"}:
        print(_help_text(), end="")
        return
    if args[0] in {"-V", "--version"}:
        print(f"uni-claude {package_version()}")
        return

    cmd, rest = args[0], args[1:]
    handlers: Mapping[str, Callable[[Sequence[str]], int]] = {
        "setup": _cmd_setup,
        "keys": _cmd_keys,
        "serve": _cmd_serve,
        "status": _cmd_status,
        "stop": _cmd_stop,
        "restart": _cmd_restart,
        "logs": _cmd_logs,
        "model": _cmd_model,
        "switch": _cmd_switch,
        "models": _cmd_models,
        "alias": _cmd_alias,
        "tier": _cmd_tier,
        "fallback": _cmd_fallback,
        "effort": _cmd_effort,
        "routing": _cmd_routing,
        "quota": _cmd_quota,
        "usage": _cmd_usage,
        "limits": _cmd_limits,
        "cost": _cmd_cost,
        "provider": _cmd_provider,
        "test": _cmd_test,
        "alerts": _cmd_alerts,
        "history": _cmd_history,
        "backup": _cmd_backup,
        "restore": _cmd_restore,
        "settings": _cmd_settings,
        "reset": _cmd_reset,
        "sync": _cmd_sync,
        "commands": _cmd_commands,
        "autostart": _cmd_autostart,
        "shims": _cmd_shims,
        "cmd": _cmd_cmd,
        "mcp": _cmd_mcp,
        "shell": _cmd_shell,
        "_shim": _cmd_shim,
        "config": _cmd_config,
        "update": _cmd_update,
    }
    if cmd in handlers:
        raise SystemExit(handlers[cmd](rest))
    if cmd == "doctor":
        from uni_claude.cli.doctor import main as doctor_main

        doctor_main(rest)
        return
    if cmd == "desktop":
        from uni_claude.cli.desktop_entrypoint import launch as desktop_launch

        desktop_launch(rest)
        return
    if cmd == "run":
        if not rest:
            print("Usage: uni run <harness> [args...]", file=sys.stderr)
            raise SystemExit(2)
        raise SystemExit(_launch_harness(rest[0], rest[1:]))
    if cmd in HARNESS_NAMES:
        raise SystemExit(_launch_harness(cmd, rest))

    print(f"Unknown command: {cmd}\n\n{_help_text()}", file=sys.stderr)
    raise SystemExit(2)

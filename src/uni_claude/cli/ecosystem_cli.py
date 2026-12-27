"""Extended ecosystem CLI subcommands, interactive model picker, MCP stdio, and shims."""

import asyncio
import contextlib
import json
import subprocess
import sys
from collections.abc import Callable, Sequence
from urllib.error import HTTPError, URLError
from urllib.request import Request

from uni_claude.application.ecosystem_commands import (
    CommandBackendPort,
    execute_ecosystem_command,
)
from uni_claude.application.mcp_server import dumps_rpc, handle_mcp_request
from uni_claude.application.model_metadata import ProviderModelInfo
from uni_claude.cli.autostart import (
    TARGET_HARNESSES,
    autostart_status,
    ensure_shims_on_path,
    remove_shims_from_path,
    resolve_real_binary_excluding_shims,
    set_login_autostart,
    spawn_silent_background_server,
    sync_targeted_shims,
)
from uni_claude.cli.local_http import open_local_request
from uni_claude.config.loader import (
    ManagedConfigStore,
    clear_settings_cache,
    compose_settings_snapshot,
    get_settings,
)
from uni_claude.config.paths import (
    ecosystem_state_path,
    quota_usage_path,
    server_log_path,
    shims_dir_path,
)
from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.config.server_urls import local_admin_url
from uni_claude.config.settings import Settings
from uni_claude.config.smart_key_setup import recommended_model_for_provider
from uni_claude.core.ecosystem_state import (
    BackgroundMode,
    EcosystemStateStore,
)
from uni_claude.core.json_types import JsonObject, load_json_value
from uni_claude.core.quota_tracker import global_quota_tracker
from uni_claude.core.smart_routing import global_key_health_tracker
from uni_claude.harnesses.claude_commands import (
    claude_commands_status,
    install_claude_commands_and_mcp,
    uninstall_claude_commands_and_mcp,
)


def _http_post_json(
    url: str, payload: JsonObject, *, timeout: float = 10.0
) -> JsonObject:
    raw = json.dumps(payload, allow_nan=False).encode("utf-8")
    req = Request(
        url,
        data=raw,
        method="POST",
        headers={"Content-Type": "application/json", "Accept": "application/json"},
    )
    with open_local_request(req, timeout=timeout) as resp:
        parsed = load_json_value(resp.read().decode("utf-8"))
    if not isinstance(parsed, dict):
        raise ValueError("Invalid local server JSON payload.")
    return parsed


class _OfflineCliBackend:
    """Offline fallback implementing CommandBackendPort when the proxy server is stopped."""

    def current_settings(self) -> Settings:
        clear_settings_cache()
        return get_settings()

    def catalog_data(self) -> tuple[list[str], dict[str, ProviderModelInfo]]:
        settings = self.current_settings()
        refs: list[str] = []
        infos: dict[str, ProviderModelInfo] = {}
        for ref in (
            settings.model,
            settings.model_fable,
            settings.model_opus,
            settings.model_sonnet,
            settings.model_haiku,
        ):
            if ref and ref not in refs:
                refs.append(ref)
        for pid in PROVIDER_CATALOG:
            pcfg = settings.providers.get(pid)
            rec = recommended_model_for_provider(pid)
            if pcfg is not None and pcfg.api_keys and rec:
                candidate = f"{pid}/{rec}"
                if candidate not in refs:
                    refs.append(candidate)
        return refs, infos

    async def apply_config_values(self, values: dict[str, str]) -> tuple[bool, str]:
        store = ManagedConfigStore()
        store.initialize()
        snapshot = store.read()
        managed = dict(snapshot.managed)
        for k, v in values.items():
            if v == "":
                managed.pop(k, None)
            else:
                managed[k] = v
        composed = compose_settings_snapshot(managed, snapshot.process)
        if not composed.settings.model:
            return False, "Invalid empty model."
        store.commit(managed)
        clear_settings_cache()
        return True, "saved offline"

    async def refresh_models_and_quotas(self) -> dict[str, int]:
        return {"refreshed_providers": 0, "synced_quota_keys": 0}

    async def reset_key_health(self) -> None:
        global_key_health_tracker().clear()

    def recent_log_lines(self, max_lines: int) -> list[str]:
        path = server_log_path()
        if not path.is_file():
            return []
        try:
            lines = path.read_text(encoding="utf-8", errors="replace").splitlines()
            return lines[-max_lines:]
        except OSError:
            return []

    def server_uptime_seconds(self) -> float | None:
        return None

    async def test_provider(self, provider_id: str) -> JsonObject:
        settings = self.current_settings()
        pcfg = settings.providers.get(provider_id)
        has_keys = bool(pcfg is not None and pcfg.api_keys)
        return {
            "provider_id": provider_id,
            "ok": has_keys,
            "models": [],
            "message": "Configured offline (start server with `uni serve` for live HTTP test)."
            if has_keys
            else f"No keys configured for `{provider_id}`.",
        }

    def autostart_info(self) -> JsonObject:
        return autostart_status()

    def configure_autostart(
        self,
        *,
        enabled: bool | None = None,
        mode: str | None = None,
        shims: dict[str, bool] | None = None,
    ) -> JsonObject:
        st = EcosystemStateStore(ecosystem_state_path()).read()
        bg_mode = st.background_mode
        if isinstance(mode, str):
            with contextlib.suppress(ValueError):
                bg_mode = BackgroundMode(mode.lower())
        if enabled is not None or mode is not None:
            set_login_autostart(
                enabled if enabled is not None else st.autostart_on_login,
                mode=bg_mode,
            )
        if shims:
            sync_targeted_shims(shims)
        return autostart_status()


def _run_unified_command(cmd_text: str, *, json_out: bool = False) -> int:
    clear_settings_cache()
    settings = get_settings()
    global_quota_tracker().bind_path(quota_usage_path())
    result_obj: JsonObject | None = None
    try:
        result_obj = _http_post_json(
            f"{local_admin_url(settings).rstrip('/admin')}/admin/api/commands/execute",
            {"command": cmd_text, "interface": "cli"},
            timeout=10.0,
        )
    except HTTPError, URLError, OSError, ValueError:
        backend: CommandBackendPort = _OfflineCliBackend()
        res = asyncio.run(
            execute_ecosystem_command(cmd_text, backend=backend, interface="cli")
        )
        result_obj = {
            "ok": res.ok,
            "command": res.command,
            "title": res.title,
            "markdown": res.markdown,
            "data": res.data,
            "mutated": res.mutated,
        }

    if json_out:
        print(json.dumps(result_obj, indent=2, ensure_ascii=False))
    else:
        print(str(result_obj.get("markdown", "")))
    return 0 if result_obj.get("ok") else 1


def _interactive_model_pick() -> int:
    clear_settings_cache()
    settings = get_settings()
    state = EcosystemStateStore(ecosystem_state_path()).read()
    options: list[str] = []
    try:
        models_resp = load_json_value(
            open_local_request(
                Request(
                    f"{local_admin_url(settings).rstrip('/admin')}/admin/api/models",
                    method="GET",
                ),
                timeout=3.0,
            )
            .read()
            .decode("utf-8")
        )
        if isinstance(models_resp, dict) and isinstance(
            models_resp.get("models"), list
        ):
            for entry in models_resp["models"]:
                if isinstance(entry, str) and entry not in options:
                    options.append(entry)
    except HTTPError, URLError, OSError, ValueError:
        pass
    for pinned in (*state.pinned_models, *state.favorite_models, *state.recent_models):
        if pinned not in options:
            options.insert(0, pinned)
    if settings.model and settings.model not in options:
        options.insert(0, settings.model)

    if not options:
        print(
            "No models available. Run `uni setup --key <KEY>` first.", file=sys.stderr
        )
        return 1

    print(f"Active model: {settings.model}\n")
    shown = options[:25]
    for i, ref in enumerate(shown, start=1):
        mark = " *" if ref == settings.model else ""
        print(f"  {i:2d}) {ref}{mark}")
    print("   a) auto (smart routing profile)")
    print("   p) previous model")
    try:
        choice = input("\nSelect number, alias, or 'q' to cancel: ").strip()
    except EOFError, KeyboardInterrupt:
        return 0
    if not choice or choice.lower() == "q":
        return 0
    if choice.lower() == "a":
        return _run_unified_command("/uni-model auto")
    if choice.lower() == "p":
        return _run_unified_command("/uni-model previous")
    if choice.isdigit():
        idx = int(choice) - 1
        if 0 <= idx < len(shown):
            return _run_unified_command(f"/uni-model {shown[idx]}")
        print("Selection out of range.", file=sys.stderr)
        return 1
    return _run_unified_command(f"/uni-model {choice}")


def handle_cli_cmd(argv: Sequence[str]) -> int:
    json_flag = "--json" in argv
    parts = [a for a in argv if a != "--json"]
    if not parts:
        return _run_unified_command("/uni-help", json_out=json_flag)
    raw = " ".join(parts)
    if not raw.startswith("/"):
        raw = f"/{raw}"
    return _run_unified_command(raw, json_out=json_flag)


def handle_cli_model(argv: Sequence[str]) -> int:
    if not argv:
        if sys.stdin.isatty():
            return _interactive_model_pick()
        return _run_unified_command("/uni-model")
    sub = argv[0].lower()
    if sub == "--pick":
        return _interactive_model_pick()
    if sub == "use":
        rest = " ".join(argv[1:]).strip()
        return _run_unified_command(f"/uni-model {rest}")
    if sub == "list":
        rest = " ".join(argv[1:]).strip()
        return _run_unified_command(f"/uni-model list {rest}".strip())
    if sub == "profile":
        rest = " ".join(argv[1:]).strip()
        return _run_unified_command(f"/uni-profile {rest}".strip())
    if sub == "compare":
        rest = " ".join(argv[1:]).strip()
        return _run_unified_command(f"/uni-compare {rest}".strip())
    if sub in {"pin", "fav", "favorite", "recent"}:
        cmd_name = "favorite" if sub == "fav" else sub
        rest = " ".join(argv[1:]).strip()
        return _run_unified_command(f"/uni-{cmd_name} {rest}".strip())
    return _run_unified_command(f"/uni-model {' '.join(argv)}")


def handle_cli_simple_slash(command: str, argv: Sequence[str]) -> int:
    json_flag = "--json" in argv
    rest = [a for a in argv if a != "--json"]
    full = f"{command} {' '.join(rest)}".strip()
    return _run_unified_command(full, json_out=json_flag)


def handle_cli_commands(argv: Sequence[str]) -> int:
    sub = argv[0].lower() if argv else "status"
    if sub == "install":
        res = install_claude_commands_and_mcp(include_desktop=True)
        print(
            f"Installed {res['installed_commands']} native Claude Code slash commands into {res['commands_dir']}.\n"
            f"Registered MCP server in {res['claude_code_mcp']}"
            + (
                f" and {res['claude_desktop_mcp']}"
                if res.get("claude_desktop_mcp_updated")
                else ""
            )
            + "."
        )
        return 0
    if sub == "uninstall":
        res = uninstall_claude_commands_and_mcp()
        print(
            f"Removed {res['removed_commands']} Uni-Claude slash command files and MCP hooks."
        )
        return 0
    status = claude_commands_status()
    print(json.dumps(status, indent=2))
    return 0


def handle_cli_autostart(argv: Sequence[str]) -> int:
    sub = argv[0].lower() if argv else "status"
    if sub == "status":
        st = autostart_status()
        print(json.dumps(st, indent=2))
        print(
            f'\nTo activate PATH shims in PowerShell:\n  $env:PATH = "{st["shims_dir"]};$env:PATH"'
        )
        return 0
    if sub == "enable":
        mode = BackgroundMode.SILENT
        if "--mode" in argv:
            idx = list(argv).index("--mode")
            if idx + 1 < len(argv):
                with contextlib.suppress(ValueError):
                    mode = BackgroundMode(argv[idx + 1].lower())
        res = set_login_autostart(True, mode=mode)
        sync_targeted_shims()
        print(
            f"Enabled silent background auto-start ({res['background_mode']} -> {res['target']})."
        )
        return 0
    if sub == "disable":
        res = set_login_autostart(False)
        print(f"Disabled OS login auto-start ({res['target']}).")
        return 0
    if sub == "mode" and len(argv) >= 2:
        try:
            mode = BackgroundMode(argv[1].lower())
        except ValueError:
            print("Choose mode: silent | tray | terminal", file=sys.stderr)
            return 2
        cur = autostart_status()
        res = set_login_autostart(bool(cur.get("autostart_on_login", False)), mode=mode)
        print(f"Background mode updated to `{res['background_mode']}`.")
        return 0
    if sub == "toggle" and len(argv) >= 3:
        target = argv[1].lower()
        if target not in TARGET_HARNESSES:
            print(
                f"Unknown harness '{target}'. Choose from: {', '.join(TARGET_HARNESSES)}",
                file=sys.stderr,
            )
            return 2
        enabled = argv[2].lower() in {"on", "true", "1", "yes", "enable"}
        res = sync_targeted_shims({target: enabled})
        print(
            f"Targeted auto-start for `{target}`: {'ON' if enabled else 'OFF'} ({res['shims_dir']})."
        )
        return 0
    if sub == "shims":
        res = sync_targeted_shims()
        print(
            f"Synced targeted harness shims at {res['shims_dir']}: {res['active_shims']}"
        )
        return 0
    if sub == "fix-path":
        res = ensure_shims_on_path()
        print(str(res.get("detail", "Updated PATH.")))
        return 0
    if sub == "remove-path":
        res = remove_shims_from_path()
        print(str(res.get("detail", "Updated PATH.")))
        return 0
    if sub == "background":
        pid = spawn_silent_background_server(mode=BackgroundMode.SILENT)
        print(f"Started silent background Uni-Claude daemon (PID {pid}).")
        return 0
    print(
        "Usage: uni autostart [status | enable [--mode silent|tray|terminal] | disable | mode <mode> | toggle <harness> <on|off> | shims | fix-path | remove-path | background]"
    )
    return 2


def handle_cli_mcp(_argv: Sequence[str]) -> int:
    """Run JSON-RPC 2.0 MCP server over stdin/stdout (bridges to running server or offline)."""
    clear_settings_cache()
    settings = get_settings()
    global_quota_tracker().bind_path(quota_usage_path())
    backend: CommandBackendPort = _OfflineCliBackend()
    mcp_url = f"{local_admin_url(settings).rstrip('/admin')}/mcp"

    for raw_line in sys.stdin:
        line = raw_line.strip()
        if not line:
            continue
        try:
            msg = load_json_value(line)
        except ValueError:
            continue
        if not isinstance(msg, dict):
            continue
        response_obj: JsonObject | None = None
        try:
            req = Request(
                mcp_url,
                data=json.dumps(msg, allow_nan=False).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with open_local_request(req, timeout=10.0) as resp:
                if resp.status != 202:
                    parsed = load_json_value(resp.read().decode("utf-8"))
                    if isinstance(parsed, dict):
                        response_obj = parsed
        except HTTPError, URLError, OSError, ValueError:
            response_obj = asyncio.run(handle_mcp_request(msg, backend=backend))

        if response_obj is not None:
            sys.stdout.write(dumps_rpc(response_obj) + "\n")
            sys.stdout.flush()
    return 0


def handle_cli_shell(argv: Sequence[str]) -> int:
    shell = argv[0].lower() if argv else ("pwsh" if sys.platform == "win32" else "bash")
    shims_dir = str(shims_dir_path())
    cmds = "serve status stop restart logs models model quota usage limits cost alias keys provider alerts history autostart commands cmd mcp setup doctor update"
    if shell in {"pwsh", "powershell"}:
        print(
            f"# Add to your $PROFILE for Uni-Claude shims & completions:\n"
            f'$env:PATH = "{shims_dir};$env:PATH"\n'
            f"Register-ArgumentCompleter -Native -CommandName uni,uni-claude -ScriptBlock {{\n"
            f"  param($wordToComplete, $commandAst, $cursorPosition)\n"
            f'  $subs = @("{cmds.replace(" ", '","')}")\n'
            f'  $subs | Where-Object {{ $_ -like "$wordToComplete*" }} | ForEach-Object {{ [System.Management.Automation.CompletionResult]::new($_, $_, "ParameterValue", $_) }}\n'
            f"}}"
        )
        return 0
    print(
        f"# Add to ~/.bashrc or ~/.zshrc for Uni-Claude shims & completions:\n"
        f'export PATH="{shims_dir}:$PATH"\n'
        f'complete -W "{cmds}" uni uni-claude'
    )
    return 0


def handle_cli_shim(
    argv: Sequence[str],
    *,
    launch_harness: Callable[[str, Sequence[str]], int],
) -> int:
    if not argv:
        return 2
    harness = argv[0].lower()
    args = argv[1:]
    state = EcosystemStateStore(ecosystem_state_path()).read()
    if state.autostart_harnesses.get(harness, False):
        return launch_harness(harness, args)
    real_bin = resolve_real_binary_excluding_shims(harness)
    if real_bin is None:
        print(
            f"Could not locate {harness} binary outside Uni-Claude shims.",
            file=sys.stderr,
        )
        return 127
    completed = subprocess.run([real_bin, *args], check=False)
    return completed.returncode

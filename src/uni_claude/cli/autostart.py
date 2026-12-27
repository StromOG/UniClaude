"""Silent background auto-start (login + targeted client shims + Windows PATH) without console windows."""

import contextlib
import ctypes
import os
import shutil
import stat
import subprocess
import sys
from collections.abc import Mapping
from dataclasses import replace
from pathlib import Path
from urllib.error import URLError
from urllib.request import Request

from uni_claude.cli.local_http import open_local_request
from uni_claude.config.paths import (
    config_dir_path,
    ecosystem_state_path,
    shims_dir_path,
)
from uni_claude.core.ecosystem_state import (
    BackgroundMode,
    EcosystemStateStore,
)
from uni_claude.core.json_types import JsonObject
from uni_claude.harnesses.config_file import atomic_write_text

TARGET_HARNESSES: tuple[str, ...] = (
    "claude",
    "codex",
    "opencode",
    "cline",
    "aider",
    "pi",
    "grok",
    "dsh",
    "hermes",
    "muse",
    "agy",
    "cursor",
)

_WINDOWS_RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
_WINDOWS_ENV_KEY = r"Environment"
_WINDOWS_VALUE_NAME = "UniClaude"
_HWND_BROADCAST = 0xFFFF
_WM_SETTINGCHANGE = 0x001A
_SMTO_ABORTIFHUNG = 0x0002


def _pythonw_exe() -> str | None:
    if sys.platform != "win32":
        return None
    sibling = Path(sys.executable).parent / "pythonw.exe"
    if sibling.is_file():
        return str(sibling)
    return shutil.which("pythonw")


def _silent_exe_path(mode: BackgroundMode) -> str:
    name = "uc-desktop" if mode is BackgroundMode.TRAY else "uc-server"
    suffix = ".exe" if sys.platform == "win32" else ""
    candidate = Path(sys.executable).parent / f"{name}{suffix}"
    if candidate.is_file():
        return str(candidate)
    return shutil.which(name) or name


def _configured_port(default: int = 8082) -> int:
    env_file = config_dir_path() / ".env"
    if not env_file.is_file():
        return default
    try:
        for raw in env_file.read_text(encoding="utf-8", errors="ignore").splitlines():
            line = raw.strip()
            if line.startswith("PORT="):
                val = line.split("=", 1)[1].strip().strip('"').strip("'")
                parsed = int(val)
                if 1 <= parsed <= 65535:
                    return parsed
    except OSError, ValueError:
        return default
    return default


def _boot_script_path() -> Path:
    return config_dir_path() / "autostart_boot.py"


def _write_boot_script() -> Path:
    """Write a quote-safe Windows auto-start boot script with error logging."""
    boot = _boot_script_path()
    content = (
        '"""Auto-generated UniClaude login boot helper (zero console, logs errors)."""\n'
        "import os\n"
        "import sys\n"
        "import traceback\n"
        "from pathlib import Path\n"
        "from urllib.request import urlopen\n\n"
        "def _port() -> int:\n"
        '    env = Path.home() / ".uni-claude" / ".env"\n'
        "    if env.is_file():\n"
        '        for line in env.read_text(encoding="utf-8", errors="ignore").splitlines():\n'
        '            s = line.strip()\n'
        '            if s.startswith("PORT="):\n'
        "                try:\n"
        '                    return int(s.split("=", 1)[1].strip().strip(\'"\').strip("\'"))\n'
        "                except ValueError:\n"
        "                    pass\n"
        "    return 8082\n\n"
        "def _already_healthy(port: int) -> bool:\n"
        "    try:\n"
        '        with urlopen(f"http://127.0.0.1:{port}/health", timeout=0.6) as resp:\n'
        "            return resp.status == 200\n"
        "    except Exception:\n"
        "        return False\n\n"
        'if __name__ == "__main__":\n'
        '    mode = "tray" if "--tray" in sys.argv else "silent"\n'
        '    log_path = Path.home() / ".uni-claude" / "logs" / "autostart.log"\n'
        "    log_path.parent.mkdir(parents=True, exist_ok=True)\n"
        "    try:\n"
        "        os.chdir(str(Path.home()))\n"
        '        if mode == "tray":\n'
        "            from uni_claude.cli.desktop_entrypoint import launch\n"
        '            launch(["--auto-started"])\n'
        "        else:\n"
        "            if not _already_healthy(_port()):\n"
        "                from uni_claude.cli.entrypoints import serve\n"
        '                serve(["--auto-started", "--no-browser"])\n'
        "    except Exception:\n"
        '        with log_path.open("a", encoding="utf-8") as fh:\n'
        "            fh.write(traceback.format_exc() + \"\\n\")\n"
        "        raise\n"
    )
    atomic_write_text(boot, content)
    return boot


def _native_launcher_exe(mode: BackgroundMode) -> Path | None:
    if sys.platform != "win32":
        return None
    repo_root = Path(__file__).resolve().parents[3]
    filename = "UniClaude-Tray.exe" if mode is BackgroundMode.TRAY else "UniClaude-Silent.exe"
    candidate = repo_root / "launchers" / filename
    return candidate if candidate.is_file() else None


def _silent_launch_command(mode: BackgroundMode) -> list[str]:
    """Return a quote-safe command with zero console windows on Windows."""
    if sys.platform == "win32":
        if mode is BackgroundMode.TERMINAL:
            return [_uni_bin(), "serve", "--no-browser"]
        native = _native_launcher_exe(mode)
        if native is not None:
            return [str(native)]
        pyw = _pythonw_exe()
        if pyw:
            boot = _write_boot_script()
            flag = "--tray" if mode is BackgroundMode.TRAY else "--silent"
            return [pyw, str(boot), flag]
    return [_silent_exe_path(mode), "--auto-started"]


def _format_win_cmd(parts: list[str]) -> str:
    return " ".join(
        f'"{part.replace(chr(34), chr(92) + chr(34))}"'
        if any(c in part for c in (" ", '"', ";"))
        else part
        for part in parts
    )


def _broadcast_env_change() -> None:
    if sys.platform != "win32":
        return
    with contextlib.suppress(Exception):
        ctypes.windll.user32.SendMessageTimeoutW(
            _HWND_BROADCAST,
            _WM_SETTINGCHANGE,
            0,
            "Environment",
            _SMTO_ABORTIFHUNG,
            2000,
            None,
        )


def _norm_dir(p: str) -> str:
    return os.path.normcase(os.path.normpath(p.strip().rstrip("\\/")))


def _windows_user_path_segments() -> list[str]:
    if sys.platform != "win32":
        return []
    import winreg

    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _WINDOWS_ENV_KEY) as key:
            val: object = winreg.QueryValueEx(key, "Path")[0]
            if isinstance(val, str):
                return [seg.strip() for seg in val.split(";") if seg.strip()]
    except FileNotFoundError, OSError:
        return []
    return []


def is_shims_in_user_path() -> bool:
    target = _norm_dir(str(shims_dir_path()))
    if sys.platform == "win32":
        return any(_norm_dir(seg) == target for seg in _windows_user_path_segments())
    return any(
        _norm_dir(seg) == target
        for seg in os.environ.get("PATH", "").split(os.pathsep)
        if seg
    )


def ensure_shims_on_path() -> JsonObject:
    """Register Uni-Claude's shims folder at the front of the user PATH."""
    shims_str = str(shims_dir_path())
    shims_dir_path().mkdir(parents=True, exist_ok=True)
    target = _norm_dir(shims_str)

    # Update live process PATH immediately as well.
    cur_proc = [s for s in os.environ.get("PATH", "").split(os.pathsep) if s]
    if not any(_norm_dir(s) == target for s in cur_proc):
        os.environ["PATH"] = os.pathsep.join([shims_str, *cur_proc])

    if sys.platform == "win32":
        import winreg

        segs = _windows_user_path_segments()
        filtered = [s for s in segs if _norm_dir(s) != target]
        updated = [shims_str, *filtered]
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, _WINDOWS_ENV_KEY) as key:
            winreg.SetValueEx(key, "Path", 0, winreg.REG_EXPAND_SZ, ";".join(updated))
        _broadcast_env_change()
        return {
            "shims_in_path": True,
            "shims_in_user_path": True,
            "shims_dir": shims_str,
            "detail": "Prepended to HKCU\\Environment\\Path; new terminals will auto-start Uni-Claude.",
        }

    return {
        "shims_in_path": True,
        "shims_in_user_path": False,
        "shims_dir": shims_str,
        "detail": f'Add `export PATH="{shims_str}:$PATH"` to your ~/.zshrc or ~/.bashrc.',
    }


def remove_shims_from_path() -> JsonObject:
    """Remove Uni-Claude's shims folder from the user PATH."""
    shims_str = str(shims_dir_path())
    target = _norm_dir(shims_str)
    cur_proc = [
        s
        for s in os.environ.get("PATH", "").split(os.pathsep)
        if s and _norm_dir(s) != target
    ]
    os.environ["PATH"] = os.pathsep.join(cur_proc)

    if sys.platform == "win32":
        import winreg

        segs = [s for s in _windows_user_path_segments() if _norm_dir(s) != target]
        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, _WINDOWS_ENV_KEY) as key:
            if segs:
                winreg.SetValueEx(key, "Path", 0, winreg.REG_EXPAND_SZ, ";".join(segs))
            else:
                with contextlib.suppress(FileNotFoundError):
                    winreg.DeleteValue(key, "Path")
        _broadcast_env_change()
    return {
        "shims_in_path": False,
        "shims_in_user_path": False,
        "shims_dir": shims_str,
        "detail": "Removed from user PATH.",
    }


def spawn_silent_background_server(
    *, mode: BackgroundMode = BackgroundMode.SILENT
) -> int | None:
    """Start Uni-Claude in the background with zero visible console windows."""
    args = _silent_launch_command(mode)
    if os.name == "nt":
        detached = int(getattr(subprocess, "DETACHED_PROCESS", 0x00000008))
        no_win = int(getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000))
        flags = 0 if mode is BackgroundMode.TERMINAL else (detached | no_win)
        if mode is BackgroundMode.TERMINAL:
            new_console = int(getattr(subprocess, "CREATE_NEW_CONSOLE", 0x00000010))
            proc = subprocess.Popen(args, creationflags=new_console, close_fds=True)
        else:
            proc = subprocess.Popen(
                args,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                creationflags=flags,
                close_fds=True,
            )
        return proc.pid
    proc = subprocess.Popen(
        args,
        stdin=subprocess.DEVNULL,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
        close_fds=True,
    )
    return proc.pid


def _vbs_launcher_path() -> Path:
    return config_dir_path() / "launch-silent.vbs"


def set_login_autostart(
    enabled: bool, *, mode: BackgroundMode = BackgroundMode.SILENT
) -> JsonObject:
    """Enable or disable silent background launch at OS user login."""
    store = EcosystemStateStore(ecosystem_state_path())
    store.mutate(
        lambda st: replace(st, autostart_on_login=enabled, background_mode=mode)
    )

    detail = ""
    if sys.platform == "win32":
        import winreg

        with winreg.CreateKey(winreg.HKEY_CURRENT_USER, _WINDOWS_RUN_KEY) as reg:
            if enabled:
                parts = _silent_launch_command(mode)
                vbs = _vbs_launcher_path()
                if mode is BackgroundMode.TERMINAL:
                    cmd = _format_win_cmd(parts)
                    if vbs.is_file():
                        with contextlib.suppress(OSError):
                            vbs.unlink()
                else:
                    # Prefer direct pythonw.exe GUI invocation (zero console window flash),
                    # and also keep launch-silent.vbs synced for manual click-to-launch.
                    cmd = _format_win_cmd(parts)
                    vbs_cmd = cmd.replace('"', '""')
                    atomic_write_text(
                        vbs,
                        f'CreateObject("WScript.Shell").Run "{vbs_cmd}", 0, False\n',
                    )
                winreg.SetValueEx(reg, _WINDOWS_VALUE_NAME, 0, winreg.REG_SZ, cmd)
                detail = f"HKCU\\{_WINDOWS_RUN_KEY}\\{_WINDOWS_VALUE_NAME}"
            else:
                with contextlib.suppress(FileNotFoundError):
                    winreg.DeleteValue(reg, _WINDOWS_VALUE_NAME)
                if _vbs_launcher_path().is_file():
                    with contextlib.suppress(OSError):
                        _vbs_launcher_path().unlink()
                detail = "removed"
    elif sys.platform == "darwin":
        plist = Path.home() / "Library/LaunchAgents/com.uniclaude.agent.plist"
        if enabled:
            exe = _silent_exe_path(mode)
            content = (
                '<?xml version="1.0" encoding="UTF-8"?>\n'
                '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" '
                '"http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n'
                '<plist version="1.0"><dict>\n'
                "  <key>Label</key><string>com.uniclaude.agent</string>\n"
                "  <key>ProgramArguments</key><array>"
                f"<string>{exe}</string><string>--auto-started</string></array>\n"
                "  <key>RunAtLoad</key><true/>\n"
                "  <key>KeepAlive</key><false/>\n"
                "</dict></plist>\n"
            )
            atomic_write_text(plist, content)
            detail = str(plist)
        elif plist.is_file():
            plist.unlink()
            detail = "removed"
    else:
        desktop = Path.home() / ".config/autostart/uni-claude.desktop"
        if enabled:
            exe = _silent_exe_path(mode)
            content = (
                "[Desktop Entry]\n"
                "Type=Application\n"
                "Name=Uni-Claude\n"
                f"Exec={exe} --auto-started\n"
                "X-GNOME-Autostart-enabled=true\n"
                "Terminal=false\n"
            )
            atomic_write_text(desktop, content)
            detail = str(desktop)
        elif desktop.is_file():
            desktop.unlink()
            detail = "removed"

    return {
        "autostart_on_login": enabled,
        "background_mode": mode.value,
        "target": detail,
    }


def _uni_bin() -> str:
    found = shutil.which("uni")
    if found:
        return found
    suffix = ".exe" if sys.platform == "win32" else ""
    sibling = Path(sys.executable).parent / f"uni{suffix}"
    return str(sibling) if sibling.is_file() else "uni"


def resolve_real_binary_excluding_shims(binary_name: str) -> str | None:
    """Resolve the underlying binary on PATH while skipping Uni-Claude's shims directory."""
    shims = _norm_dir(str(shims_dir_path()))
    raw_path = os.environ.get("PATH", "")
    parts = [p for p in raw_path.split(os.pathsep) if p and _norm_dir(p) != shims]
    return shutil.which(binary_name, path=os.pathsep.join(parts))


def sync_targeted_shims(
    enabled_harnesses: Mapping[str, bool] | None = None,
    *,
    auto_register_path: bool = True,
) -> JsonObject:
    """Create or remove lightweight PATH shims for toggled harnesses."""
    store = EcosystemStateStore(ecosystem_state_path())
    if enabled_harnesses is not None:
        clean = {
            k.strip().lower(): v
            for k, v in enabled_harnesses.items()
            if k.strip().lower() in TARGET_HARNESSES
        }
        state = store.mutate(
            lambda st: replace(
                st,
                autostart_harnesses={**st.autostart_harnesses, **clean},
            )
        )
    else:
        state = store.read()

    shims_dir = shims_dir_path()
    shims_dir.mkdir(parents=True, exist_ok=True)
    uni_exe = _uni_bin()
    active: list[str] = []

    for harness in TARGET_HARNESSES:
        enabled = state.autostart_harnesses.get(harness, False)
        cmd_file = shims_dir / (f"{harness}.cmd" if os.name == "nt" else harness)
        if enabled:
            if os.name == "nt":
                atomic_write_text(
                    cmd_file,
                    f'@echo off\r\n"{uni_exe}" _shim {harness} %*\r\n',
                )
            else:
                atomic_write_text(
                    cmd_file,
                    f'#!/usr/bin/env sh\nexec "{uni_exe}" _shim {harness} "$@"\n',
                )
                cmd_file.chmod(cmd_file.stat().st_mode | stat.S_IXUSR | stat.S_IXGRP)
            active.append(harness)
        else:
            if cmd_file.is_file():
                with contextlib.suppress(OSError):
                    cmd_file.unlink()

    if auto_register_path and active and "PYTEST_CURRENT_TEST" not in os.environ:
        ensure_shims_on_path()

    return {
        "shims_dir": str(shims_dir),
        "active_shims": active,
        "harnesses": dict(state.autostart_harnesses),
    }


def _login_entry_status() -> tuple[bool, str]:
    if sys.platform == "win32":
        import winreg

        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, _WINDOWS_RUN_KEY) as reg:
                val: object = winreg.QueryValueEx(reg, _WINDOWS_VALUE_NAME)[0]
                if isinstance(val, str) and val.strip():
                    return True, val.strip()
        except FileNotFoundError, OSError:
            return False, ""
        return False, ""
    if sys.platform == "darwin":
        plist = Path.home() / "Library/LaunchAgents/com.uniclaude.agent.plist"
        return plist.is_file(), (str(plist) if plist.is_file() else "")
    desktop = Path.home() / ".config/autostart/uni-claude.desktop"
    return desktop.is_file(), (str(desktop) if desktop.is_file() else "")


def _probe_local_health(port: int | None = None) -> bool:
    actual_port = port if port is not None else _configured_port()
    url = f"http://127.0.0.1:{actual_port}/health"
    try:
        with open_local_request(Request(url, method="GET"), timeout=0.35) as resp:
            return resp.status == 200
    except URLError, OSError, ValueError:
        return False


def autostart_status(*, in_server: bool = False, port: int | None = None) -> JsonObject:
    """Return full login auto-start, background mode, PATH, and targeted harness shim status."""
    actual_port = port if port is not None else _configured_port()
    store = EcosystemStateStore(ecosystem_state_path())
    state = store.read()
    shims_dir = shims_dir_path()
    shims_norm = _norm_dir(str(shims_dir))
    proc_path_segs = [s for s in os.environ.get("PATH", "").split(os.pathsep) if s]
    in_proc_path = any(_norm_dir(s) == shims_norm for s in proc_path_segs)
    in_user_path = is_shims_in_user_path()
    in_path = in_proc_path or in_user_path
    login_configured, login_target = _login_entry_status()

    installed: list[str] = []
    if shims_dir.is_dir():
        for h in TARGET_HARNESSES:
            target = shims_dir / (f"{h}.cmd" if os.name == "nt" else h)
            if target.is_file():
                installed.append(h)

    harness_bins: JsonObject = {
        h: resolve_real_binary_excluding_shims(h) for h in TARGET_HARNESSES
    }
    server_running = True if in_server else _probe_local_health(actual_port)

    return {
        "autostart_on_login": state.autostart_on_login,
        "background_mode": state.background_mode.value,
        "proxy_inline_commands": state.proxy_inline_commands,
        "shims_dir": str(shims_dir),
        "shims_in_path": in_path,
        "shims_in_user_path": in_user_path,
        "shims_in_process_path": in_proc_path,
        "login_entry_configured": login_configured,
        "login_target": login_target,
        "vbs_ready": _vbs_launcher_path().is_file(),
        "pythonw_available": _pythonw_exe() is not None,
        "server_running": server_running,
        "server_pid": os.getpid() if in_server else None,
        "server_url": f"http://127.0.0.1:{actual_port}",
        "installed_shims": installed,
        "harnesses": {
            h: state.autostart_harnesses.get(h, False) for h in TARGET_HARNESSES
        },
        "harness_bins": harness_bins,
    }

"""Launch Uni-Claude in a sleek chromeless native-style app window on Windows/macOS/Linux."""

import os
import shutil
import subprocess
import sys
import webbrowser
from pathlib import Path

from uni_claude.config.paths import config_dir_path


def _find_default_windows_browser() -> str | None:
    if sys.platform != "win32":
        return None
    import winreg

    try:
        with winreg.OpenKey(
            winreg.HKEY_CURRENT_USER,
            r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
        ) as key:
            prog_id: object = winreg.QueryValueEx(key, "ProgId")[0]
        if not isinstance(prog_id, str) or not prog_id:
            return None
        with winreg.OpenKey(
            winreg.HKEY_CLASSES_ROOT, rf"{prog_id}\shell\open\command"
        ) as cmd_key:
            raw = str(winreg.QueryValueEx(cmd_key, "")[0] or "")
        exe = raw[1:].split('"', 1)[0] if raw.startswith('"') else raw.split(" ", 1)[0]
        if exe and Path(exe).is_file():
            return exe
    except OSError:
        return None
    return None


def _find_chromium_app_browser() -> str | None:
    if sys.platform == "win32":
        default_exe = _find_default_windows_browser()
        if default_exe and any(
            name in default_exe.lower()
            for name in ("chrome", "brave", "vivaldi", "opera", "helium", "msedge")
        ):
            return default_exe
        local_app_data = os.environ.get("LOCALAPPDATA", "")
        candidates = [
            r"C:\Program Files\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
            r"C:\Program Files (x86)\BraveSoftware\Brave-Browser\Application\brave.exe",
            r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        ]
        if local_app_data:
            local = Path(local_app_data)
            candidates = [
                str(local / r"imput\Helium\Application\chrome.exe"),
                str(local / r"Google\Chrome\Application\chrome.exe"),
                str(local / r"BraveSoftware\Brave-Browser\Application\brave.exe"),
                str(local / r"Vivaldi\Application\vivaldi.exe"),
                str(local / r"Programs\Opera GX\opera.exe"),
                str(local / r"Programs\Opera\opera.exe"),
                *candidates,
            ]
        for path in candidates:
            if Path(path).is_file():
                return path
        return shutil.which("chrome") or shutil.which("brave") or shutil.which("msedge")
    if sys.platform == "darwin":
        for app_bin in (
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
            "/Applications/Chromium.app/Contents/MacOS/Chromium",
        ):
            if Path(app_bin).is_file():
                return app_bin
    return (
        shutil.which("google-chrome")
        or shutil.which("brave-browser")
        or shutil.which("chromium")
        or shutil.which("microsoft-edge")
    )


def open_native_app_window(
    url: str,
    *,
    width: int = 1280,
    height: int = 820,
    profile_name: str = "app-window-profile",
) -> bool:
    """Open URL in a frameless-style app window with zero tabs/address bar."""
    browser = _find_chromium_app_browser()
    if browser is None:
        return webbrowser.open(url)

    profile_dir = config_dir_path() / profile_name
    profile_dir.mkdir(parents=True, exist_ok=True)
    args = [
        browser,
        f"--app={url}",
        f"--window-size={width},{height}",
        f"--user-data-dir={profile_dir}",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-features=TranslateUI",
    ]
    creationflags = 0
    if os.name == "nt":
        creationflags = int(getattr(subprocess, "DETACHED_PROCESS", 0x00000008)) | int(
            getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        )
    try:
        subprocess.Popen(
            args,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            creationflags=creationflags,
            close_fds=True,
        )
        return True
    except OSError:
        return webbrowser.open(url)


def open_quick_popover_window(base_url: str) -> bool:
    """Open the compact native-style Uni-Claude quick popover window."""
    popover_url = f"{base_url.rstrip('/')}/admin/popover"
    return open_native_app_window(
        popover_url,
        width=390,
        height=560,
        profile_name="popover-window-profile",
    )

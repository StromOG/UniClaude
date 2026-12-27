"""pystray adapter for the Windows tray and macOS menu bar."""

from collections.abc import Callable
from io import BytesIO

from PIL import Image
from pystray import Icon, Menu, MenuItem

from uni_claude.cli.commands import load_server_settings
from uni_claude.cli.desktop import DesktopController, launch_desktop
from uni_claude.cli.desktop_assets import app_icon_bytes
from uni_claude.cli.desktop_window import (
    open_native_app_window,
    open_quick_popover_window,
)
from uni_claude.config.server_urls import local_admin_url


class PystrayDesktopTray:
    """Render native desktop lifecycle actions and chromeless app launch from the tray."""

    def __init__(self, controller: DesktopController) -> None:
        self._controller = controller
        self._icon: Icon = Icon(
            "uni-claude",
            _create_icon(),
            "UniClaude",
            Menu(
                MenuItem("Open Uni-Claude App", self._open_app, default=True),
                MenuItem("Quick Popover", self._open_popover),
                MenuItem("Open Free Hub", self._open_free_hub),
                MenuItem("Open Auto-Start", self._open_autostart),
                Menu.SEPARATOR,
                MenuItem("Check Server Status", self._check_status),
                MenuItem("Restart Server", self._restart_server),
                Menu.SEPARATOR,
                MenuItem("Quit", self._quit),
            ),
        )

    def run(self, setup: Callable[[], None]) -> None:
        def ready(icon: Icon) -> None:
            icon.visible = True
            setup()

        self._icon.run(setup=ready)

    def stop(self) -> None:
        self._icon.stop()

    def _base_url(self) -> str:
        settings = load_server_settings()
        return local_admin_url(settings).removesuffix("/admin")

    def _open_app(self, _icon: Icon, _item: MenuItem) -> None:
        open_native_app_window(f"{self._base_url()}/admin")

    def _open_popover(self, _icon: Icon, _item: MenuItem) -> None:
        open_quick_popover_window(self._base_url())

    def _open_free_hub(self, _icon: Icon, _item: MenuItem) -> None:
        open_native_app_window(f"{self._base_url()}/admin/free_hub")

    def _open_autostart(self, _icon: Icon, _item: MenuItem) -> None:
        open_native_app_window(f"{self._base_url()}/admin/autostart")

    def _check_status(self, _icon: Icon, _item: MenuItem) -> None:
        self._icon.notify(
            f"Server is {self._controller.status}.",
            "UniClaude",
        )

    def _restart_server(self, _icon: Icon, _item: MenuItem) -> None:
        self._controller.restart_server()

    def _quit(self, _icon: Icon, _item: MenuItem) -> None:
        self._controller.quit()


def _create_icon() -> Image.Image:
    """Load the same branded artwork used by native desktop launchers."""

    with Image.open(BytesIO(app_icon_bytes(".png"))) as image:
        return image.convert("RGBA")


def launch(*, auto_started: bool = False) -> None:
    """Launch the supported native tray adapter."""

    launch_desktop(PystrayDesktopTray, auto_started=auto_started)

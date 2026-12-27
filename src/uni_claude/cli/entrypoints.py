"""Lightweight entry points for installed Uni-Claude commands."""

import sys
from collections.abc import Sequence

from uni_claude.core.version import package_version


def serve(argv: Sequence[str] | None = None) -> None:
    """Start the FastAPI server (registered as ``uc-server``)."""
    if _print_version_if_requested(argv):
        return

    # Keep the server composition root off metadata-only command paths.
    from uni_claude.cli.commands import serve as run_server

    args = sys.argv[1:] if argv is None else argv
    has_console = sys.stdout is not None and sys.stderr is not None
    run_server(
        console_logging=("--auto-started" not in args) and has_console,
        open_admin_browser=(
            False
            if ("--no-browser" in args or "--auto-started" in args)
            else None
        ),
    )


def _print_version_if_requested(argv: Sequence[str] | None) -> bool:
    args = sys.argv[1:] if argv is None else argv
    if "--version" not in args:
        return False
    print(f"uni-claude {package_version()}")
    return True


def doctor(argv: Sequence[str] | None = None) -> None:
    """Print and copy a local diagnostic report (registered as ``uc-doctor``)."""
    if _print_version_if_requested(argv):
        return
    from uni_claude.cli.doctor import main

    main(argv)


def uni(argv: Sequence[str] | None = None) -> None:
    """Unified Uni-Claude CLI entrypoint (registered as ``uni`` and ``uni-claude``)."""
    args = sys.argv[1:] if argv is None else argv
    if len(args) >= 1 and "--version" in args:
        print(f"uni-claude {package_version()}")
        return
    from uni_claude.cli.uni_cli import main

    main(args)

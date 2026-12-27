"""Atomic JSON read/write with cross-process locking and backup recovery."""

import contextlib
import json
import os
import shutil
import tempfile
from collections.abc import Callable
from pathlib import Path

from uni_claude.core.interprocess_lock import InterprocessFileLock
from uni_claude.core.json_types import JsonObject, load_json_value


def lock_path_for(target: Path) -> Path:
    """Return sibling lock path for one atomic JSON store."""
    return target.with_name(f"{target.name}.lock")


def backup_path_for(target: Path) -> Path:
    """Return sibling backup path for one atomic JSON store."""
    return target.with_name(f"{target.name}.bak")


def read_json_object_safe(path: Path) -> JsonObject:
    """Read a JSON object from disk, falling back to `.bak` on corruption."""
    for candidate in (path, backup_path_for(path)):
        try:
            raw = candidate.read_text(encoding="utf-8")
        except OSError:
            continue
        try:
            parsed = load_json_value(raw)
        except ValueError:
            continue
        if isinstance(parsed, dict):
            return parsed
    return {}


def write_json_object_atomic(path: Path, payload: JsonObject) -> None:
    """Write a JSON object atomically while preserving a `.bak` recovery copy."""
    path.parent.mkdir(parents=True, exist_ok=True)
    serialized = (
        json.dumps(payload, indent=2, ensure_ascii=False, allow_nan=False) + "\n"
    )
    if path.is_file():
        with contextlib.suppress(OSError):
            shutil.copy2(path, backup_path_for(path))
    temporary: Path | None = None
    try:
        with tempfile.NamedTemporaryFile(
            mode="w",
            encoding="utf-8",
            newline="\n",
            dir=path.parent,
            prefix=f".{path.name}.",
            suffix=".tmp",
            delete=False,
        ) as handle:
            temporary = Path(handle.name)
            handle.write(serialized)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, path)
    finally:
        if temporary is not None and temporary.exists():
            with contextlib.suppress(OSError):
                temporary.unlink()


def mutate_json_object_locked(
    path: Path,
    mutator: Callable[[JsonObject], JsonObject],
    *,
    timeout: float = 5.0,
) -> JsonObject:
    """Load, transform, and atomically persist a JSON object under an interprocess lock."""
    lock = InterprocessFileLock(lock_path_for(path))
    if not lock.acquire(wait=True, timeout=timeout):
        raise TimeoutError(f"Could not acquire state lock for {path}")
    try:
        current = read_json_object_safe(path)
        updated = mutator(current)
        write_json_object_atomic(path, updated)
        return updated
    finally:
        lock.release()

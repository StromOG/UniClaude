"""Unified cross-interface ecosystem state (aliases, history, routing profiles, alerts, auto-start)."""

import re
import shlex
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from enum import StrEnum
from pathlib import Path

from uni_claude.core.atomic_json import (
    mutate_json_object_locked,
    read_json_object_safe,
)
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.core.smart_routing import SmartRoutingStrategy

ECOSYSTEM_SCHEMA_VERSION = 1
_MAX_HISTORY = 100
_MAX_RECENT = 20

_ALIAS_NAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,47}$")

PRIMARY_COMMANDS: frozenset[str] = frozenset(
    {
        "/uni",
        "/uni-model",
        "/uni-switch",
        "/uni-models",
        "/uni-help",
        "/uni-status",
        "/uni-alias",
        "/uni-tier",
        "/uni-fallback",
        "/uni-effort",
        "/uni-routing",
        "/uni-quota",
        "/uni-usage",
        "/uni-keys",
        "/uni-provider",
        "/uni-test",
        "/uni-profile",
        "/uni-reset",
        "/uni-settings",
        "/uni-history",
        "/uni-version",
        "/uni-pin",
        "/uni-recent",
        "/uni-favorite",
        "/uni-compare",
        "/uni-cost",
        "/uni-limits",
        "/uni-alerts",
        "/uni-logs",
        "/uni-doctor",
        "/uni-backup",
        "/uni-restore",
        "/uni-sync",
        "/uni-cache",
        "/uni-weights",
        "/uni-forecast",
        "/uni-free",
        "/uni-autostart",
        "/uni-shims",
        "/uni-shortcuts",
        "/uni-quick",
        "/uni-about",
    }
)

DEFAULT_COMMAND_ALIASES: dict[str, str] = {
    "/um": "/uni-model",
    "/umodel": "/uni-model",
    "/uw": "/uni-switch",
    "/ut": "/uni-tier",
    "/ufb": "/uni-fallback",
    "/ue": "/uni-effort",
    "/uroute": "/uni-routing",
    "/uq": "/uni-quota",
    "/uu": "/uni-usage",
    "/ucost": "/uni-cost",
    "/us": "/uni-status",
    "/uh": "/uni-help",
    "/ua": "/uni-alias",
    "/uk": "/uni-keys",
    "/utest": "/uni-test",
    "/uauto": "/uni-autostart",
    "/up": "/uni-pin",
    "/uf": "/uni-favorite",
    "/ur": "/uni-recent",
    "/uc": "/uni-compare",
    "/ul": "/uni-limits",
    "/uv": "/uni-version",
    "/ucache": "/uni-cache",
    "/uweights": "/uni-weights",
    "/uforecast": "/uni-forecast",
    "/ufree": "/uni-free",
}

SEMANTIC_ALIAS_NAMES: frozenset[str] = frozenset(
    {"fast", "smart", "coding", "balanced", "cheap", "default"}
)


class RoutingProfile(StrEnum):
    """High-level user routing intent profiles."""

    FAST = "fast"
    SMART = "smart"
    BALANCED = "balanced"
    ECONOMY = "economy"
    CUSTOM = "custom"


def routing_profile_to_strategy(profile: RoutingProfile) -> SmartRoutingStrategy:
    """Map an ecosystem routing profile onto the core routing strategy."""
    if profile is RoutingProfile.FAST:
        return SmartRoutingStrategy.HEADROOM_FIRST
    if profile is RoutingProfile.SMART:
        return SmartRoutingStrategy.QUALITY_FIRST
    if profile is RoutingProfile.ECONOMY:
        return SmartRoutingStrategy.FREE_FIRST
    return SmartRoutingStrategy.BALANCED


class BackgroundMode(StrEnum):
    """How Uni-Claude runs cleanly in the background."""

    TRAY = "tray"
    SILENT = "silent"
    TERMINAL = "terminal"


@dataclass(frozen=True, slots=True)
class SwitchHistoryEntry:
    """One recorded model or profile transition across any interface."""

    timestamp: float
    interface: str
    from_model: str
    to_model: str
    reason: str = ""

    def to_json(self) -> JsonObject:
        return {
            "timestamp": round(self.timestamp, 3),
            "interface": self.interface,
            "from_model": self.from_model,
            "to_model": self.to_model,
            "reason": self.reason,
        }


@dataclass(frozen=True, slots=True)
class EcosystemState:
    """Canonical cross-interface Uni-Claude user state."""

    schema_version: int = ECOSYSTEM_SCHEMA_VERSION
    revision: int = 1
    aliases: dict[str, str] = field(default_factory=dict)
    command_aliases: dict[str, str] = field(
        default_factory=lambda: dict(DEFAULT_COMMAND_ALIASES)
    )
    default_alias: str | None = None
    previous_model: str | None = None
    pinned_models: list[str] = field(default_factory=list)
    favorite_models: list[str] = field(default_factory=list)
    recent_models: list[str] = field(default_factory=list)
    routing_profile: RoutingProfile = RoutingProfile.BALANCED
    custom_routing_priority: list[str] = field(default_factory=list)
    history: list[SwitchHistoryEntry] = field(default_factory=list)
    alerts_enabled: bool = True
    low_quota_threshold_pct: int = 20
    alert_cooldown_seconds: int = 900
    proxy_inline_commands: bool = True
    background_mode: BackgroundMode = BackgroundMode.SILENT
    autostart_on_login: bool = False
    autostart_harnesses: dict[str, bool] = field(
        default_factory=lambda: {"claude": True, "codex": True}
    )
    disabled_providers: list[str] = field(default_factory=list)

    def to_json(self) -> JsonObject:
        return {
            "schema_version": self.schema_version,
            "revision": self.revision,
            "aliases": dict(sorted(self.aliases.items())),
            "command_aliases": dict(sorted(self.command_aliases.items())),
            "default_alias": self.default_alias,
            "previous_model": self.previous_model,
            "pinned_models": list(self.pinned_models),
            "favorite_models": list(self.favorite_models),
            "recent_models": list(self.recent_models),
            "routing_profile": self.routing_profile.value,
            "custom_routing_priority": list(self.custom_routing_priority),
            "history": [entry.to_json() for entry in self.history[-_MAX_HISTORY:]],
            "alerts_enabled": self.alerts_enabled,
            "low_quota_threshold_pct": self.low_quota_threshold_pct,
            "alert_cooldown_seconds": self.alert_cooldown_seconds,
            "proxy_inline_commands": self.proxy_inline_commands,
            "background_mode": self.background_mode.value,
            "autostart_on_login": self.autostart_on_login,
            "autostart_harnesses": dict(sorted(self.autostart_harnesses.items())),
            "disabled_providers": list(self.disabled_providers),
        }


def _string_list(raw: JsonValue, *, limit: int = 100) -> list[str]:
    if not isinstance(raw, list):
        return []
    seen: set[str] = set()
    items: list[str] = []
    for entry in raw:
        if isinstance(entry, str):
            val = entry.strip()
            if val and val not in seen:
                seen.add(val)
                items.append(val)
                if len(items) >= limit:
                    break
    return items


def _string_dict(raw: JsonValue) -> dict[str, str]:
    if not isinstance(raw, dict):
        return {}
    result: dict[str, str] = {}
    for k, v in raw.items():
        if isinstance(k, str) and isinstance(v, str):
            ks, vs = k.strip(), v.strip()
            if ks and vs:
                result[ks] = vs
    return result


def parse_ecosystem_state(raw: JsonObject) -> EcosystemState:
    """Decode and migrate raw JSON into a validated :class:`EcosystemState`."""
    schema_version = raw.get("schema_version")
    rev = raw.get("revision")
    aliases = _string_dict(raw.get("aliases"))

    cmd_aliases = dict(DEFAULT_COMMAND_ALIASES)
    for k, v in _string_dict(raw.get("command_aliases")).items():
        norm_k = k if k.startswith("/") else f"/{k}"
        norm_v = v if v.startswith("/") else f"/{v}"
        if norm_k not in PRIMARY_COMMANDS and norm_v in PRIMARY_COMMANDS:
            cmd_aliases[norm_k] = norm_v

    default_alias_raw = raw.get("default_alias")
    default_alias = (
        default_alias_raw.strip()
        if isinstance(default_alias_raw, str) and default_alias_raw.strip()
        else None
    )
    prev_raw = raw.get("previous_model")
    previous_model = (
        prev_raw.strip() if isinstance(prev_raw, str) and prev_raw.strip() else None
    )

    profile_raw = raw.get("routing_profile")
    try:
        profile = (
            RoutingProfile(profile_raw.lower())
            if isinstance(profile_raw, str)
            else RoutingProfile.BALANCED
        )
    except ValueError:
        profile = RoutingProfile.BALANCED

    bg_raw = raw.get("background_mode")
    try:
        bg_mode = (
            BackgroundMode(bg_raw.lower())
            if isinstance(bg_raw, str)
            else BackgroundMode.SILENT
        )
    except ValueError:
        bg_mode = BackgroundMode.SILENT

    history: list[SwitchHistoryEntry] = []
    raw_hist = raw.get("history")
    if isinstance(raw_hist, list):
        for entry in raw_hist[-_MAX_HISTORY:]:
            if not isinstance(entry, dict):
                continue
            ts = entry.get("timestamp")
            iface = entry.get("interface")
            frm = entry.get("from_model")
            to = entry.get("to_model")
            reason = entry.get("reason")
            if (
                isinstance(ts, (int, float))
                and isinstance(iface, str)
                and isinstance(frm, str)
                and isinstance(to, str)
            ):
                history.append(
                    SwitchHistoryEntry(
                        timestamp=float(ts),
                        interface=iface,
                        from_model=frm,
                        to_model=to,
                        reason=reason if isinstance(reason, str) else "",
                    )
                )

    threshold_raw = raw.get("low_quota_threshold_pct")
    threshold = (
        max(1, min(90, threshold_raw))
        if isinstance(threshold_raw, int) and not isinstance(threshold_raw, bool)
        else 20
    )
    cooldown_raw = raw.get("alert_cooldown_seconds")
    cooldown = (
        max(10, min(86400, cooldown_raw))
        if isinstance(cooldown_raw, int) and not isinstance(cooldown_raw, bool)
        else 900
    )

    harnesses_raw = raw.get("autostart_harnesses")
    autostart_harnesses: dict[str, bool] = {"claude": True, "codex": True}
    if isinstance(harnesses_raw, dict):
        for k, v in harnesses_raw.items():
            if isinstance(k, str) and isinstance(v, bool):
                autostart_harnesses[k.strip().lower()] = v

    return EcosystemState(
        schema_version=(
            schema_version
            if isinstance(schema_version, int) and schema_version >= 1
            else ECOSYSTEM_SCHEMA_VERSION
        ),
        revision=rev if isinstance(rev, int) and rev >= 1 else 1,
        aliases=aliases,
        command_aliases=cmd_aliases,
        default_alias=default_alias,
        previous_model=previous_model,
        pinned_models=_string_list(raw.get("pinned_models")),
        favorite_models=_string_list(raw.get("favorite_models")),
        recent_models=_string_list(raw.get("recent_models"), limit=_MAX_RECENT),
        routing_profile=profile,
        custom_routing_priority=_string_list(raw.get("custom_routing_priority")),
        history=history,
        alerts_enabled=(
            raw.get("alerts_enabled")
            if isinstance(raw.get("alerts_enabled"), bool)
            else True
        ),
        low_quota_threshold_pct=threshold,
        alert_cooldown_seconds=cooldown,
        proxy_inline_commands=(
            raw.get("proxy_inline_commands")
            if isinstance(raw.get("proxy_inline_commands"), bool)
            else True
        ),
        background_mode=bg_mode,
        autostart_on_login=(
            raw.get("autostart_on_login")
            if isinstance(raw.get("autostart_on_login"), bool)
            else False
        ),
        autostart_harnesses=autostart_harnesses,
        disabled_providers=_string_list(raw.get("disabled_providers"), limit=200),
    )


def validate_alias_name(name: str) -> str:
    """Validate a custom model alias name cleanly."""
    cleaned = name.strip().lower()
    if not cleaned:
        raise ValueError("Alias name cannot be empty.")
    if cleaned in {
        "list",
        "add",
        "remove",
        "rm",
        "delete",
        "set-default",
        "auto",
        "previous",
    }:
        raise ValueError(
            f"'{cleaned}' is a reserved subcommand and cannot be an alias."
        )
    if not _ALIAS_NAME_RE.fullmatch(cleaned):
        raise ValueError(
            "Alias must start with a letter or digit and use only letters, digits, '.', '_', ':', or '-'."
        )
    return cleaned


class EcosystemStateStore:
    """Cross-process atomic store for unified ecosystem state with O(1) stat cache."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._lock = threading.Lock()
        self._cached_sig: tuple[int, int] | None = None
        self._cached_state: EcosystemState = EcosystemState()

    @property
    def path(self) -> Path:
        return self._path

    def read(self) -> EcosystemState:
        """Return cached state when file mtime/size matches, avoiding JSON re-parse on hot path."""
        try:
            st = self._path.stat()
            sig = (st.st_mtime_ns, st.st_size)
        except OSError:
            sig = None
        with self._lock:
            if sig is not None and sig == self._cached_sig:
                return self._cached_state
            if (
                sig is None
                and self._cached_sig is None
                and self._path.exists() is False
            ):
                return self._cached_state
            raw = read_json_object_safe(self._path)
            parsed = parse_ecosystem_state(raw) if raw else EcosystemState()
            self._cached_sig = sig
            self._cached_state = parsed
            return parsed

    def mutate(self, fn: Callable[[EcosystemState], EcosystemState]) -> EcosystemState:
        """Apply an atomic cross-process update and refresh the in-process cache."""

        def _apply(raw: JsonObject) -> JsonObject:
            current = parse_ecosystem_state(raw) if raw else EcosystemState()
            updated = fn(current)
            next_state = EcosystemState(
                schema_version=ECOSYSTEM_SCHEMA_VERSION,
                revision=current.revision + 1,
                aliases=updated.aliases,
                command_aliases=updated.command_aliases,
                default_alias=updated.default_alias,
                previous_model=updated.previous_model,
                pinned_models=updated.pinned_models[:50],
                favorite_models=updated.favorite_models[:50],
                recent_models=updated.recent_models[:_MAX_RECENT],
                routing_profile=updated.routing_profile,
                custom_routing_priority=updated.custom_routing_priority[:50],
                history=updated.history[-_MAX_HISTORY:],
                alerts_enabled=updated.alerts_enabled,
                low_quota_threshold_pct=updated.low_quota_threshold_pct,
                alert_cooldown_seconds=updated.alert_cooldown_seconds,
                proxy_inline_commands=updated.proxy_inline_commands,
                background_mode=updated.background_mode,
                autostart_on_login=updated.autostart_on_login,
                autostart_harnesses=updated.autostart_harnesses,
                disabled_providers=updated.disabled_providers[:200],
            )
            return next_state.to_json()

        saved_raw = mutate_json_object_locked(self._path, _apply)
        saved = parse_ecosystem_state(saved_raw)
        try:
            st = self._path.stat()
            sig: tuple[int, int] | None = (st.st_mtime_ns, st.st_size)
        except OSError:
            sig = None
        with self._lock:
            self._cached_sig = sig
            self._cached_state = saved
        return saved

    def record_model_switch(
        self,
        *,
        from_model: str,
        to_model: str,
        interface: str,
        reason: str = "",
    ) -> EcosystemState:
        """Record a model switch cleanly in recent history and previous_model."""

        def _update(st: EcosystemState) -> EcosystemState:
            recent = [to_model, *[m for m in st.recent_models if m != to_model]][
                :_MAX_RECENT
            ]
            history = list(st.history)
            history.append(
                SwitchHistoryEntry(
                    timestamp=time.time(),
                    interface=interface,
                    from_model=from_model,
                    to_model=to_model,
                    reason=reason,
                )
            )
            previous = (
                from_model
                if from_model and from_model != to_model
                else st.previous_model
            )
            return EcosystemState(
                schema_version=st.schema_version,
                revision=st.revision,
                aliases=st.aliases,
                command_aliases=st.command_aliases,
                default_alias=st.default_alias,
                previous_model=previous,
                pinned_models=st.pinned_models,
                favorite_models=st.favorite_models,
                recent_models=recent,
                routing_profile=st.routing_profile,
                custom_routing_priority=st.custom_routing_priority,
                history=history,
                alerts_enabled=st.alerts_enabled,
                low_quota_threshold_pct=st.low_quota_threshold_pct,
                alert_cooldown_seconds=st.alert_cooldown_seconds,
                proxy_inline_commands=st.proxy_inline_commands,
                background_mode=st.background_mode,
                autostart_on_login=st.autostart_on_login,
                autostart_harnesses=st.autostart_harnesses,
            )

        return self.mutate(_update)


def normalize_slash_command(
    raw_text: str,
    *,
    state: EcosystemState | None = None,
) -> tuple[str, list[str]] | None:
    """Parse raw text into `(canonical_command, args)` or None if not a Uni command."""
    stripped = raw_text.strip()
    if not stripped.startswith("/"):
        return None
    try:
        tokens = shlex.split(stripped)
    except ValueError:
        tokens = stripped.split()
    if not tokens:
        return None
    head = tokens[0].split("@", 1)[0].lower()
    aliases = state.command_aliases if state is not None else DEFAULT_COMMAND_ALIASES
    canonical = aliases.get(head, head)
    if canonical not in PRIMARY_COMMANDS:
        return None
    return canonical, tokens[1:]

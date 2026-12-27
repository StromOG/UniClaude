"""Unified reusable command engine across Claude, MCP, CLI, Web UI, and bots."""

import contextlib
import json
import re
from dataclasses import dataclass, field, replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Protocol

from uni_claude.application.model_aliases import (
    compare_two_models,
    resolve_model_query,
    semantic_role_candidates,
)
from uni_claude.application.model_metadata import ProviderModelInfo
from uni_claude.config.free_tier_directory import free_tier_summary
from uni_claude.config.model_refs import ModelFallback, split_provider_model_ref
from uni_claude.config.paths import (
    backups_dir_path,
    ecosystem_state_path,
    managed_env_path,
    quota_usage_path,
)
from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.config.reasoning import (
    ROOT_REASONING_PREFERENCES,
    ROUTE_REASONING_PREFERENCES,
    ReasoningPreference,
)
from uni_claude.config.server_urls import local_admin_url, local_proxy_root_url
from uni_claude.config.settings import Settings
from uni_claude.config.smart_key_setup import recommended_model_for_provider
from uni_claude.core.atomic_json import read_json_object_safe, write_json_object_atomic
from uni_claude.core.bandit_routing import global_bandit_store
from uni_claude.core.ecosystem_state import (
    EcosystemStateStore,
    RoutingProfile,
    normalize_slash_command,
    routing_profile_to_strategy,
    validate_alias_name,
)
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.core.quota_forecast import compute_provider_forecast
from uni_claude.core.quota_tracker import QuotaUsageTracker, global_quota_tracker
from uni_claude.core.response_cache import global_response_cache
from uni_claude.core.smart_routing import (
    KeyHealthTracker,
    SmartRoutingStrategy,
    global_key_health_tracker,
)
from uni_claude.core.version import package_version


class CommandBackendPort(Protocol):
    """Runtime or CLI backend supplying live settings, catalog, and mutations."""

    def current_settings(self) -> Settings: ...

    def catalog_data(self) -> tuple[list[str], dict[str, ProviderModelInfo]]: ...

    async def apply_config_values(self, values: dict[str, str]) -> tuple[bool, str]: ...

    async def refresh_models_and_quotas(self) -> dict[str, int]: ...

    async def reset_key_health(self) -> None: ...

    def recent_log_lines(self, max_lines: int) -> list[str]: ...

    def server_uptime_seconds(self) -> float | None: ...

    async def test_provider(self, provider_id: str) -> JsonObject: ...

    def autostart_info(self) -> JsonObject: ...

    def configure_autostart(
        self,
        *,
        enabled: bool | None = None,
        mode: str | None = None,
        shims: dict[str, bool] | None = None,
    ) -> JsonObject: ...


@dataclass(frozen=True, slots=True)
class CommandResult:
    """Structured command result consumable by Claude SSE, MCP JSON, CLI, and UI."""

    ok: bool
    command: str
    title: str
    markdown: str
    data: JsonObject = field(default_factory=dict)
    mutated: bool = False


_COMMAND_SPECS: tuple[tuple[str, str, str], ...] = (
    ("/uni", "Uni-Claude status & quick summary", "General"),
    ("/uni-help", "Display all commands & aliases (`/uh`)", "General"),
    (
        "/uni-status",
        "Active model, profile, providers & server status (`/us`)",
        "General",
    ),
    ("/uni-version", "Show Uni-Claude version & endpoints (`/uv`)", "General"),
    ("/uni-about", "Show ecosystem capabilities & architecture", "General"),
    ("/uni-model", "Switch or inspect active model (`/um`, `/umodel`)", "Models"),
    ("/uni-switch", "Switch model or provider cleanly (`/uw`)", "Models"),
    ("/uni-models", "Search and list discovered models", "Models"),
    ("/uni-alias", "Manage persistent model aliases (`/ua`)", "Models"),
    (
        "/uni-tier",
        "Set Claude tiers (`fable|opus|sonnet|haiku|default`) (`/ut`)",
        "Models",
    ),
    (
        "/uni-fallback",
        "Manage ordered fallback model chain (`/ufb`)",
        "Models",
    ),
    (
        "/uni-effort",
        "Inspect/set default or tier reasoning effort (`/ue`)",
        "Models",
    ),
    (
        "/uni-profile",
        "Switch routing profile (`fast|smart|balanced|economy|custom`)",
        "Models",
    ),
    (
        "/uni-routing",
        "Inspect/configure smart routing, rotation & failover (`/uroute`)",
        "Models",
    ),
    ("/uni-pin", "Pin/unpin priority models (`/up`)", "Models"),
    ("/uni-favorite", "Manage favorite models (`/uf`)", "Models"),
    ("/uni-recent", "Show recently used models (`/ur`)", "Models"),
    ("/uni-compare", "Compare two models side-by-side (`/uc`)", "Models"),
    (
        "/uni-quota",
        "Pooled API quota & balance visualizer (`/uq`)",
        "Quota & Telemetry",
    ),
    (
        "/uni-usage",
        "Token, request & daily/monthly usage stats (`/uu`)",
        "Quota & Telemetry",
    ),
    (
        "/uni-cost",
        "Estimated cost breakdown across models & providers (`/ucost`)",
        "Quota & Telemetry",
    ),
    (
        "/uni-limits",
        "Live rate-limit headroom & cooldown timers (`/ul`)",
        "Quota & Telemetry",
    ),
    (
        "/uni-cache",
        "Response cache status, toggle, or clear (`/ucache`)",
        "Quota & Telemetry",
    ),
    (
        "/uni-weights",
        "Bandit routing weights & key policy (`/uweights`)",
        "Models",
    ),
    (
        "/uni-forecast",
        "Quota exhaustion forecast & low-balance warnings (`/uforecast`)",
        "Quota & Telemetry",
    ),
    (
        "/uni-free",
        "Stacked free-tier monthly token pool & keyless providers (`/ufree`)",
        "Quota & Telemetry",
    ),
    ("/uni-keys", "Inspect masked API keys & health (`/uk`)", "Quota & Telemetry"),
    ("/uni-provider", "Inspect or switch configured providers", "Quota & Telemetry"),
    (
        "/uni-test",
        "Test live provider connectivity & models (`/utest`)",
        "Quota & Telemetry",
    ),
    ("/uni-alerts", "Configure quota threshold & cooldown alerts", "System & Ops"),
    ("/uni-history", "View model-switch & profile history", "System & Ops"),
    ("/uni-settings", "View/update quick Uni-Claude settings", "System & Ops"),
    ("/uni-reset", "Clear key cooldowns, circuits, alerts or history", "System & Ops"),
    (
        "/uni-sync",
        "Refresh live model catalogs & official provider quotas",
        "System & Ops",
    ),
    ("/uni-logs", "Inspect recent redacted server logs", "System & Ops"),
    ("/uni-doctor", "Run integration & config diagnostics", "System & Ops"),
    ("/uni-backup", "Create or list config & alias backups", "System & Ops"),
    ("/uni-restore", "Restore config & aliases from backup", "System & Ops"),
    (
        "/uni-autostart",
        "Configure silent background & login auto-start (`/uauto`)",
        "System & Ops",
    ),
    ("/uni-shims", "Toggle per-agent auto-start PATH shims", "System & Ops"),
    ("/uni-shortcuts", "Show keyboard & slash shortcuts", "System & Ops"),
    ("/uni-quick", "Show active quick actions", "System & Ops"),
)

_SAFE_BACKUP_KEYS: tuple[str, ...] = (
    "MODEL",
    "MODEL_FABLE",
    "MODEL_OPUS",
    "MODEL_SONNET",
    "MODEL_HAIKU",
    "MODEL_FALLBACKS",
    "REASONING_POLICY",
    "REASONING_FABLE",
    "REASONING_OPUS",
    "REASONING_SONNET",
    "REASONING_HAIKU",
    "SMART_ROUTING_STRATEGY",
    "SMART_AUTO_KEY_ROTATION",
    "SMART_CROSS_PROVIDER_FAILOVER",
    "SMART_PREEMPTIVE_HEADROOM_PCT",
    "SMART_CIRCUIT_BREAKER_THRESHOLD",
    "SMART_KEY_COOLDOWN_SECONDS",
    "SMART_MAX_FAILOVER_HOPS",
    "SMART_SAFE_FAILOVER_ON_AUTH",
)

_BACKUP_NAME_RE = re.compile(r"^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$")


def _format_tokens(count: int) -> str:
    if count >= 1_000_000:
        return f"{count / 1_000_000:.2f}M"
    if count >= 1_000:
        return f"{count / 1_000:.1f}k"
    return str(count)


def _mask_secret(raw: str) -> str:
    cleaned = raw.strip()
    if len(cleaned) <= 8:
        return "••••••••"
    return f"{cleaned[:4]}••••{cleaned[-4:]}"


def _configured_key_counts(settings: Settings) -> dict[str, int]:
    counts: dict[str, int] = {}
    for pid in PROVIDER_CATALOG:
        pcfg = settings.providers.get(pid)
        if pcfg is not None and pcfg.api_keys:
            counts[pid] = len(pcfg.api_keys)
    for cp in settings.custom_providers:
        counts[cp.provider_id] = max(1, len(cp.api_keys))
    return counts


def _num_int(val: object) -> int:
    return val if isinstance(val, int) and not isinstance(val, bool) else 0


def _num_float(val: object) -> float:
    return (
        float(val)
        if isinstance(val, (int, float)) and not isinstance(val, bool)
        else 0.0
    )


async def execute_ecosystem_command(
    raw_text: str,
    *,
    backend: CommandBackendPort,
    interface: str = "cli",
    state_store: EcosystemStateStore | None = None,
    quota_tracker: QuotaUsageTracker | None = None,
    health_tracker: KeyHealthTracker | None = None,
) -> CommandResult:
    """Execute any Uni-Claude `/uni-*` command or alias against live backend state."""
    store = state_store or EcosystemStateStore(ecosystem_state_path())
    q_tracker = quota_tracker or global_quota_tracker()
    q_tracker.bind_path(quota_usage_path())
    h_tracker = health_tracker or global_key_health_tracker()
    state = store.read()
    settings = backend.current_settings()

    parsed = normalize_slash_command(raw_text, state=state)
    if parsed is None:
        return CommandResult(
            ok=False,
            command=raw_text.strip(),
            title="Unknown command",
            markdown="Unrecognized Uni-Claude command. Run `/uni-help` to see all commands and aliases.",
        )

    cmd, args = parsed
    catalog_refs, model_infos = backend.catalog_data()

    if cmd == "/uni-cache":
        cache = global_response_cache()
        sub = args[0].lower() if args else "status"
        if sub in {"on", "enable", "true"}:
            st = cache.configure(enabled=True)
            return CommandResult(
                ok=True,
                command=cmd,
                title="Response Cache Enabled",
                markdown=(
                    f"Exact-match LRU response cache is now **ON** "
                    f"(TTL `{st['ttl_seconds']}s`, max `{st['max_entries']}` entries)."
                ),
                data=st,
                mutated=True,
            )
        if sub in {"off", "disable", "false"}:
            st = cache.configure(enabled=False)
            return CommandResult(
                ok=True,
                command=cmd,
                title="Response Cache Disabled",
                markdown="Exact-match LRU response cache is now **OFF**.",
                data=st,
                mutated=True,
            )
        if sub in {"clear", "flush"}:
            removed = cache.clear()
            return CommandResult(
                ok=True,
                command=cmd,
                title="Response Cache Cleared",
                markdown=f"Cleared `{removed}` cached entries.",
                data=cache.stats(),
                mutated=True,
            )
        st = cache.stats()
        return CommandResult(
            ok=True,
            command=cmd,
            title="Response Cache",
            markdown=(
                f"### Exact-Match Response Cache\n"
                f"- **Enabled**: `{st['enabled']}`\n"
                f"- **Entries**: `{st['entries']} / {st['max_entries']}`\n"
                f"- **Hit Rate**: `{st['hit_rate_pct']}%` (`{st['hits']}` hits / `{st['misses']}` misses)\n"
                f"- **Tokens Saved**: `{st['tokens_saved']}`\n"
                f"- **Usage**: `/uni-cache [status|on|off|clear]`"
            ),
            data=st,
        )

    if cmd == "/uni-weights":
        bstore = global_bandit_store()
        if args:
            sub = args[0].lower()
            if sub in {"balanced", "smartest", "fastest", "reliable"}:
                snap = bstore.update({"preset": sub})
                return CommandResult(
                    ok=True,
                    command=cmd,
                    title="Bandit Weights Updated",
                    markdown=f"Bandit routing preset set to **`{sub}`** (`{snap['effective_weights']}`).",
                    data=snap,
                    mutated=True,
                )
            if len(args) >= 3:
                try:
                    w_rel, w_spd, w_int = (
                        float(args[0]),
                        float(args[1]),
                        float(args[2]),
                    )
                    snap = bstore.update(
                        {
                            "weights": {
                                "reliability": w_rel,
                                "speed": w_spd,
                                "intelligence": w_int,
                            }
                        }
                    )
                    return CommandResult(
                        ok=True,
                        command=cmd,
                        title="Custom Bandit Weights",
                        markdown=f"Custom weights saved: `{snap['effective_weights']}`.",
                        data=snap,
                        mutated=True,
                    )
                except ValueError:
                    pass
            return CommandResult(
                ok=False,
                command=cmd,
                title="Invalid Weights",
                markdown="Usage: `/uni-weights [balanced|smartest|fastest|reliable|<rel> <spd> <intel>]`",
            )
        snap = bstore.snapshot()
        return CommandResult(
            ok=True,
            command=cmd,
            title="Bandit Routing Weights",
            markdown=(
                f"### Bandit Routing Weights\n"
                f"- **Preset**: `{snap['preset']}`\n"
                f"- **Effective Weights**: `{snap['effective_weights']}`\n"
                f"- **Key Policy**: `{snap['key_selection_policy']}`\n"
                f"- **Peak Hours**: `{snap['peak_hours']}`"
            ),
            data=snap,
        )

    if cmd == "/uni-forecast":
        q_tracker.flush()
        pooled = q_tracker.pooled_report(
            configured_key_counts=_configured_key_counts(settings),
            health=h_tracker,
        )
        provs = pooled.get("providers")
        lines = ["### Daily Quota Exhaustion Forecast"]
        forecasts: list[JsonValue] = []
        if isinstance(provs, list):
            for entry in provs:
                if not isinstance(entry, dict):
                    continue
                pid = str(entry.get("provider_id", ""))
                used_raw = entry.get("requests_today")
                rem_raw = entry.get("remaining_requests")
                lim_raw = entry.get("limit_requests")
                reset_raw = entry.get("reset_at")
                f = compute_provider_forecast(
                    provider_id=pid,
                    used=used_raw if isinstance(used_raw, int) else None,
                    remaining=rem_raw if isinstance(rem_raw, int) else None,
                    limit=lim_raw if isinstance(lim_raw, int) else None,
                    recent_requests=used_raw if isinstance(used_raw, int) else 0,
                    reset_at_iso=reset_raw if isinstance(reset_raw, str) else None,
                )
                forecasts.append(f)
                flag = "LOW" if f["low_balance"] else "OK"
                eta = f["estimated_exhaustion_at"] or "n/a"
                lines.append(
                    f"- **`{pid}`** [{flag}]: remaining=`{f['remaining']}` / `{f['limit']}` · exhaustion_eta=`{eta}`"
                )
        if len(lines) == 1:
            lines.append("- No provider quota observations recorded yet.")
        return CommandResult(
            ok=True,
            command=cmd,
            title="Quota Forecast",
            markdown="\n".join(lines),
            data={"providers": forecasts},
        )

    if cmd == "/uni-free":
        configured = {
            pid
            for pid, cfg in settings.providers.items()
            if bool(cfg.api_keys) or PROVIDER_CATALOG[pid].local
        }
        summary_data = free_tier_summary(configured)
        lines = [
            "### Stacked Free-Tier Monthly Token Pool",
            f"- **Active Budget**: `~{summary_data['active_monthly_tokens_millions']}M tokens/mo` "
            f"({summary_data['configured_free_providers']} / {summary_data['total_catalog_providers']} providers)",
            f"- **Catalog Total**: `~{summary_data['total_catalog_monthly_tokens_millions']}M tokens/mo` "
            f"({summary_data['keyless_count']} keyless/local unlimited options)",
        ]
        return CommandResult(
            ok=True,
            command=cmd,
            title="Free-Tier Token Pool",
            markdown="\n".join(lines),
            data=summary_data,
        )

    if cmd == "/uni":
        q_tracker.flush()
        pooled = q_tracker.pooled_report(
            configured_key_counts=_configured_key_counts(settings),
            health=h_tracker,
        )
        summary = pooled.get("summary")
        headroom = (
            summary.get("pooled_headroom_pct", 100.0)
            if isinstance(summary, dict)
            else 100.0
        )
        reqs = summary.get("total_requests", 0) if isinstance(summary, dict) else 0
        lines = [
            f"### Uni-Claude Control Center (`v{package_version()}`)",
            f"- **Active Model**: `{settings.model}`",
            f"- **Routing Profile**: `{state.routing_profile.value.upper()}` (`strategy={settings.smart_routing_strategy}`)",
            f"- **Pooled Key Headroom**: `{headroom}%` · **Requests**: `{reqs}`",
            f"- **Admin Panel**: `{local_admin_url(settings)}`",
            "",
            "Quick commands: `/um <model|alias|auto|previous>` · `/uq` (quota) · `/us` (status) · `/uh` (all commands)",
        ]
        return CommandResult(
            ok=True,
            command=cmd,
            title="Uni-Claude",
            markdown="\n".join(lines),
            data={
                "active_model": settings.model,
                "profile": state.routing_profile.value,
            },
        )

    if cmd == "/uni-help":
        by_cat: dict[str, list[str]] = {}
        for name, desc, cat in _COMMAND_SPECS:
            by_cat.setdefault(cat, []).append(f"- `{name}` — {desc}")
        sections: list[str] = ["### Uni-Claude Commands"]
        for cat, items in by_cat.items():
            sections.append(f"\n**{cat}**")
            sections.extend(items)
        alias_pairs = ", ".join(
            f"`{k}` → `{v}`" for k, v in sorted(state.command_aliases.items())
        )
        sections.append(f"\n**Command Aliases**: {alias_pairs}")
        return CommandResult(
            ok=True,
            command=cmd,
            title="Uni-Claude Help",
            markdown="\n".join(sections),
        )

    if cmd == "/uni-version":
        return CommandResult(
            ok=True,
            command=cmd,
            title="Version",
            markdown=(
                f"**Uni-Claude `v{package_version()}`**\n"
                f"- Proxy URL: `{local_proxy_root_url(settings)}`\n"
                f"- Admin UI: `{local_admin_url(settings)}`\n"
                f"- Active Model: `{settings.model}`"
            ),
            data={"version": package_version()},
        )

    if cmd == "/uni-about":
        return CommandResult(
            ok=True,
            command=cmd,
            title="About Uni-Claude",
            markdown=(
                f"**Uni-Claude v{package_version()}** — Unified multi-provider gateway, smart key failover, "
                "model alias router, quota visualizer, and harness ecosystem across Claude Code, "
                "Claude Desktop, Codex, VS Code, Terminal CLI, MCP, and Web Admin."
            ),
        )

    if cmd == "/uni-status":
        counts = _configured_key_counts(settings)
        uptime = backend.server_uptime_seconds()
        up_str = (
            f"{int(uptime)}s" if isinstance(uptime, (int, float)) else "offline/cli"
        )
        return CommandResult(
            ok=True,
            command=cmd,
            title="System Status",
            markdown=(
                "### Uni-Claude Status\n"
                f"- **Active Model**: `{settings.model}`\n"
                f"- **Previous Model**: `{state.previous_model or 'none'}`\n"
                f"- **Routing Profile**: `{state.routing_profile.value.upper()}` (`{settings.smart_routing_strategy}`)\n"
                f"- **Providers Ready**: `{len(counts)}` (`{sum(counts.values())}` keys configured)\n"
                f"- **Discovered Models**: `{len(catalog_refs)}`\n"
                f"- **Background Mode**: `{state.background_mode.value}` · **Uptime**: `{up_str}`\n"
                f"- **Inline Proxy Commands**: `{'ON' if state.proxy_inline_commands else 'OFF'}`"
            ),
            data={
                "model": settings.model,
                "profile": state.routing_profile.value,
                "providers_ready": len(counts),
                "keys_total": sum(counts.values()),
            },
        )

    if cmd in {"/uni-models", "/uni-model", "/uni-switch"}:
        provider_filter: str | None = None
        set_default = True
        positional: list[str] = []
        idx = 0
        while idx < len(args):
            tok = args[idx]
            if tok in {"--provider", "-p"} and idx + 1 < len(args):
                provider_filter = args[idx + 1]
                idx += 2
                continue
            if tok == "--no-default":
                set_default = False
                idx += 1
                continue
            positional.append(tok)
            idx += 1

        action = positional[0].lower() if positional else "show"
        if cmd == "/uni-models" or action == "list":
            search_q = (
                " ".join(positional[1:] if action == "list" else positional)
                .strip()
                .lower()
            )
            filtered = list(catalog_refs)
            if settings.model and settings.model not in filtered:
                filtered.insert(0, settings.model)
            if provider_filter:
                pf = provider_filter.strip().lower()
                filtered = [
                    r
                    for r in filtered
                    if "/" in r and split_provider_model_ref(r)[0].lower() == pf
                ]
            if search_q:
                filtered = [r for r in filtered if search_q in r.lower()]
            lines = [
                f"### Available Models ({len(filtered)}) — Active: `{settings.model}`"
            ]
            for ref in filtered[:30]:
                mark = " *(active)*" if ref == settings.model else ""
                pin = " [pinned]" if ref in state.pinned_models else ""
                fav = " [fav]" if ref in state.favorite_models else ""
                info = model_infos.get(ref) or model_infos.get(
                    split_provider_model_ref(ref)[1] if "/" in ref else ref
                )
                cap = ""
                if info and info.context_window_tokens:
                    cap += f" · {info.context_window_tokens // 1000}K"
                if info and info.supports_thinking:
                    cap += " · thinking"
                lines.append(f"- `{ref}`{cap}{pin}{fav}{mark}")
            if len(filtered) > 30:
                lines.append(
                    f"\nShowing 30 of {len(filtered)}. Pass a search term or `--provider <id>`."
                )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Available Models",
                markdown="\n".join(lines),
                data={"count": len(filtered), "models": filtered[:30]},
            )

        if cmd in {"/uni-model", "/uni-switch"} and (
            not positional
            or (
                len(positional) == 1
                and action in {"show", "current", "status", "info", "model"}
                and action not in state.aliases
            )
        ):
            aliases = semantic_role_candidates(settings, state)
            alias_text = ", ".join(
                f"`{k}`=`{v}`" for k, v in sorted(aliases.items())[:8]
            )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Active Model",
                markdown=(
                    f"### Active Model: `{settings.model}`\n"
                    f"- **Profile**: `{state.routing_profile.value.upper()}`\n"
                    f"- **Previous**: `{state.previous_model or 'none'}`\n"
                    f"- **Aliases**: {alias_text}\n\n"
                    "Switch with `/uni-model <name|alias|auto|previous|provider>` or `/uni-model list`."
                ),
                data={"active_model": settings.model},
            )

        query_text = " ".join(positional)
        res = resolve_model_query(
            query_text,
            settings=settings,
            state=state,
            catalog_refs=catalog_refs,
            model_infos=model_infos,
            provider_filter=provider_filter,
            health=h_tracker,
        )
        # Convenience: allow passing bare provider id (e.g. `/um groq`) to pick its recommended/discovered model.
        chosen_ref = res.resolved_ref
        matched_by = res.matched_by
        explanation = res.explanation
        if chosen_ref is None and len(positional) == 1 and provider_filter is None:
            pid_guess = positional[0].strip().lower()
            configured = _configured_key_counts(settings)
            if pid_guess in configured or pid_guess in PROVIDER_CATALOG:
                provider_models = [
                    r
                    for r in catalog_refs
                    if "/" in r and split_provider_model_ref(r)[0].lower() == pid_guess
                ]
                rec_m = recommended_model_for_provider(pid_guess)
                chosen_ref = (
                    provider_models[0]
                    if provider_models
                    else (
                        rec_m
                        if (not rec_m or rec_m.startswith(f"{pid_guess}/"))
                        else f"{pid_guess}/{rec_m}"
                    )
                )
                matched_by = f"provider:{pid_guess}"
                explanation = f"Selected `{chosen_ref}` for provider `{pid_guess}`."
        if chosen_ref is None:
            sug = (
                "\n\nSuggestions:\n"
                + "\n".join(f"- `/um {s}`" for s in res.suggestions)
                if res.suggestions
                else ""
            )
            return CommandResult(
                ok=False,
                command=cmd,
                title="Model Switch Not Applied",
                markdown=f"{explanation}{sug}",
                data={"suggestions": list(res.suggestions)},
            )

        prev = settings.model
        if chosen_ref == prev:
            return CommandResult(
                ok=True,
                command=cmd,
                title="Model Unchanged",
                markdown=f"Active model is already `{prev}`. ({explanation})",
                data={"model": prev, "previous_model": state.previous_model},
            )

        ok, detail = await backend.apply_config_values({"MODEL": chosen_ref})
        if not ok:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Model Switch Failed",
                markdown=f"Could not switch model to `{chosen_ref}`: {detail}",
            )
        new_state = store.record_model_switch(
            from_model=prev,
            to_model=chosen_ref,
            interface=interface,
            reason=f"{matched_by}{' (default)' if set_default else ''}",
        )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Model Switched",
            markdown=(
                f"Switched active model: `{prev}` → **`{chosen_ref}`**\n"
                f"- Resolution: {explanation}\n"
                f"- Undo anytime with `/um previous`"
            ),
            data={
                "previous_model": new_state.previous_model,
                "active_model": chosen_ref,
                "matched_by": matched_by,
            },
            mutated=True,
        )

    if cmd == "/uni-alias":
        sub = args[0].lower() if args else "list"
        if sub == "list":
            merged = semantic_role_candidates(settings, state)
            lines = ["### Model Aliases"]
            for name, target in sorted(merged.items()):
                custom_tag = " *(custom)*" if name in state.aliases else " *(built-in)*"
                def_tag = " **[default]**" if name == state.default_alias else ""
                lines.append(f"- `{name}` → `{target}`{custom_tag}{def_tag}")
            lines.append(
                "\nUsage: `/uni-alias add <name> <provider/model>` · `/uni-alias remove <name>` · `/uni-alias set-default <name>`"
            )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Model Aliases",
                markdown="\n".join(lines),
                data={"aliases": dict(merged)},
            )

        if sub == "add":
            if len(args) < 3:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Syntax",
                    markdown="Usage: `/uni-alias add <alias_name> <provider/model>`",
                )
            try:
                alias_name = validate_alias_name(args[1])
            except ValueError as err:
                return CommandResult(
                    ok=False, command=cmd, title="Invalid Alias", markdown=str(err)
                )
            target_query = " ".join(args[2:])
            resolved = resolve_model_query(
                target_query,
                settings=settings,
                state=state,
                catalog_refs=catalog_refs,
                model_infos=model_infos,
                health=h_tracker,
            )
            if resolved.resolved_ref is None:
                sug = (
                    "\n\nMatching models:\n"
                    + "\n".join(f"- `{s}`" for s in resolved.suggestions)
                    if resolved.suggestions
                    else ""
                )
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Alias Target",
                    markdown=f"{resolved.explanation}{sug}",
                )
            target_ref = resolved.resolved_ref
            # Duplicate detection: warn if another alias already points to this exact model unless overwriting same alias
            dup = [
                k
                for k, v in state.aliases.items()
                if v == target_ref and k != alias_name
            ]
            updated = store.mutate(
                lambda st: replace(st, aliases={**st.aliases, alias_name: target_ref})
            )
            note = f" (note: alias `{dup[0]}` also points to this model)" if dup else ""
            return CommandResult(
                ok=True,
                command=cmd,
                title="Alias Saved",
                markdown=f"Saved alias `{alias_name}` → `{target_ref}`{note}. Use `/um {alias_name}` anytime.",
                data={"aliases": dict(updated.aliases)},
                mutated=True,
            )

        if sub in {"remove", "rm", "delete"}:
            if len(args) < 2:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Syntax",
                    markdown="Usage: `/uni-alias remove <alias_name>`",
                )
            target_name = args[1].strip().lower()
            if target_name not in state.aliases:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Alias Not Found",
                    markdown=f"No custom alias named `{target_name}` exists.",
                )
            store.mutate(
                lambda st: replace(
                    st,
                    aliases={k: v for k, v in st.aliases.items() if k != target_name},
                    default_alias=(
                        None if st.default_alias == target_name else st.default_alias
                    ),
                )
            )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Alias Removed",
                markdown=f"Removed custom alias `{target_name}`.",
                mutated=True,
            )

        if sub == "set-default":
            if len(args) < 2:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Syntax",
                    markdown="Usage: `/uni-alias set-default <alias_name>`",
                )
            target_name = args[1].strip().lower()
            merged = semantic_role_candidates(settings, state)
            if target_name not in merged:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Unknown Alias",
                    markdown=f"Alias `{target_name}` is not defined. Create it first with `/uni-alias add`.",
                )
            target_model = merged[target_name]
            ok, detail = await backend.apply_config_values({"MODEL": target_model})
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Failed", markdown=detail
                )
            prev = settings.model
            store.mutate(lambda st: replace(st, default_alias=target_name))
            store.record_model_switch(
                from_model=prev,
                to_model=target_model,
                interface=interface,
                reason=f"set-default:{target_name}",
            )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Default Alias Updated",
                markdown=f"Default alias set to `{target_name}` (`{target_model}`).",
                mutated=True,
            )

        return CommandResult(
            ok=False,
            command=cmd,
            title="Unknown Subcommand",
            markdown="Use `/uni-alias list|add|remove|set-default`.",
        )

    if cmd == "/uni-tier":
        tier_keys: dict[str, str] = {
            "default": "MODEL",
            "fable": "MODEL_FABLE",
            "opus": "MODEL_OPUS",
            "sonnet": "MODEL_SONNET",
            "haiku": "MODEL_HAIKU",
        }
        if not args or args[0].lower() == "list":
            return CommandResult(
                ok=True,
                command=cmd,
                title="Claude Tier Overrides",
                markdown=(
                    "### Tier Model Mapping\n"
                    f"- `default` (`MODEL`): `{settings.model}`\n"
                    f"- `fable` (`MODEL_FABLE`): `{settings.model_fable or '(inherits MODEL)'}`\n"
                    f"- `opus` (`MODEL_OPUS`): `{settings.model_opus or '(inherits MODEL)'}`\n"
                    f"- `sonnet` (`MODEL_SONNET`): `{settings.model_sonnet or '(inherits MODEL)'}`\n"
                    f"- `haiku` (`MODEL_HAIKU`): `{settings.model_haiku or '(inherits MODEL)'}`\n\n"
                    "Set with `/uni-tier <fable|opus|sonnet|haiku|default> <model|alias|none>`."
                ),
            )
        tier_name = args[0].strip().lower()
        if tier_name not in tier_keys or len(args) < 2:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Tier Usage",
                markdown="Usage: `/uni-tier <default|fable|opus|sonnet|haiku> <model|alias|none>`",
            )
        env_key = tier_keys[tier_name]
        raw_target = " ".join(args[1:]).strip()
        if raw_target.lower() in {"none", "clear", "unset", "inherit"}:
            if tier_name == "default":
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Action",
                    markdown="`default` (`MODEL`) cannot be unset.",
                )
            ok, detail = await backend.apply_config_values({env_key: ""})
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Failed", markdown=detail
                )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Tier Cleared",
                markdown=f"Cleared `{env_key}` override (now inherits `MODEL`: `{settings.model}`).",
                mutated=True,
            )
        resolved = resolve_model_query(
            raw_target,
            settings=settings,
            state=state,
            catalog_refs=catalog_refs,
            model_infos=model_infos,
            health=h_tracker,
        )
        if resolved.resolved_ref is None:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Model Not Found",
                markdown=resolved.explanation,
                data={"suggestions": list(resolved.suggestions)},
            )
        ok, detail = await backend.apply_config_values({env_key: resolved.resolved_ref})
        if not ok:
            return CommandResult(ok=False, command=cmd, title="Failed", markdown=detail)
        return CommandResult(
            ok=True,
            command=cmd,
            title="Tier Updated",
            markdown=f"Set `{env_key}` → **`{resolved.resolved_ref}`**.",
            data={
                "tier": tier_name,
                "env_key": env_key,
                "model": resolved.resolved_ref,
            },
            mutated=True,
        )

    if cmd == "/uni-fallback":
        existing_fbs: list[ModelFallback] = list(settings.model_fallbacks or ())
        sub = args[0].lower() if args else "list"
        if sub == "list":
            lines = ["### Ordered Fallback Chain"]
            if not existing_fbs:
                lines.append(
                    "No fallbacks configured yet. Add one with `/uni-fallback add <model|alias> [effort]`."
                )
            else:
                for i, fb in enumerate(existing_fbs, start=1):
                    lines.append(
                        f"{i}. `{fb.model}` · reasoning=`{fb.reasoning.value}` · key #{fb.api_key_number}"
                    )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Fallback Chain",
                markdown="\n".join(lines),
            )
        if sub == "clear":
            ok, detail = await backend.apply_config_values({"MODEL_FALLBACKS": ""})
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Failed", markdown=detail
                )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Fallbacks Cleared",
                markdown="Removed all ordered fallback models.",
                mutated=True,
            )
        if sub == "add":
            if len(args) < 2:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Fallback Usage",
                    markdown="Usage: `/uni-fallback add <model|alias> [inherit|off|client|low|medium|high|xhigh|max]`",
                )
            pref = ReasoningPreference.INHERIT
            query_tokens = list(args[1:])
            if len(query_tokens) >= 2:
                with contextlib.suppress(ValueError):
                    cand_pref = ReasoningPreference(query_tokens[-1].lower())
                    if cand_pref in ROUTE_REASONING_PREFERENCES:
                        pref = cand_pref
                        query_tokens = query_tokens[:-1]
            resolved = resolve_model_query(
                " ".join(query_tokens),
                settings=settings,
                state=state,
                catalog_refs=catalog_refs,
                model_infos=model_infos,
                health=h_tracker,
            )
            if resolved.resolved_ref is None:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Model Not Found",
                    markdown=resolved.explanation,
                )
            new_fb = ModelFallback(
                model=resolved.resolved_ref, reasoning=pref, api_key_number=1
            )
            merged_fbs = [
                fb
                for fb in existing_fbs
                if not (fb.model == new_fb.model and fb.api_key_number == 1)
            ]
            merged_fbs.append(new_fb)
            encoded = json.dumps(
                [fb.model_dump(mode="json") for fb in merged_fbs],
                ensure_ascii=False,
                separators=(",", ":"),
            )
            ok, detail = await backend.apply_config_values({"MODEL_FALLBACKS": encoded})
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Failed", markdown=detail
                )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Fallback Added",
                markdown=f"Added fallback #{len(merged_fbs)}: `{new_fb.model}` (`{new_fb.reasoning.value}`).",
                mutated=True,
            )
        if sub in {"remove", "rm", "delete"} and len(args) >= 2:
            target = " ".join(args[1:]).strip()
            updated_fbs: list[ModelFallback]
            if target.isdigit():
                idx_rm = int(target) - 1
                if idx_rm < 0 or idx_rm >= len(existing_fbs):
                    return CommandResult(
                        ok=False,
                        command=cmd,
                        title="Out of Range",
                        markdown=f"Fallback index must be between 1 and {len(existing_fbs)}.",
                    )
                removed_item = existing_fbs[idx_rm]
                updated_fbs = [fb for i, fb in enumerate(existing_fbs) if i != idx_rm]
            else:
                updated_fbs = [
                    fb for fb in existing_fbs if fb.model.lower() != target.lower()
                ]
                if len(updated_fbs) == len(existing_fbs):
                    return CommandResult(
                        ok=False,
                        command=cmd,
                        title="Not Found",
                        markdown=f"No fallback matched `{target}`.",
                    )
                removed_item = next(
                    fb for fb in existing_fbs if fb.model.lower() == target.lower()
                )
            encoded = (
                json.dumps(
                    [fb.model_dump(mode="json") for fb in updated_fbs],
                    ensure_ascii=False,
                    separators=(",", ":"),
                )
                if updated_fbs
                else ""
            )
            ok, detail = await backend.apply_config_values({"MODEL_FALLBACKS": encoded})
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Failed", markdown=detail
                )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Fallback Removed",
                markdown=f"Removed `{removed_item.model}` from fallback chain ({len(updated_fbs)} remaining).",
                mutated=True,
            )
        return CommandResult(
            ok=False,
            command=cmd,
            title="Fallback Usage",
            markdown="Use `/uni-fallback list | add <model> [effort] | remove <index|model> | clear`.",
        )

    if cmd == "/uni-effort":
        tier_env: dict[str, str] = {
            "default": "REASONING_POLICY",
            "fable": "REASONING_FABLE",
            "opus": "REASONING_OPUS",
            "sonnet": "REASONING_SONNET",
            "haiku": "REASONING_HAIKU",
        }
        if not args:
            return CommandResult(
                ok=True,
                command=cmd,
                title="Reasoning Effort",
                markdown=(
                    "### Reasoning Policy\n"
                    f"- `default` (`REASONING_POLICY`): `{settings.reasoning_policy.value}`\n"
                    f"- `fable`: `{settings.reasoning_fable.value}` · `opus`: `{settings.reasoning_opus.value}`\n"
                    f"- `sonnet`: `{settings.reasoning_sonnet.value}` · `haiku`: `{settings.reasoning_haiku.value}`\n\n"
                    "Set with `/uni-effort <off|client|low|medium|high|xhigh|max>` or `/uni-effort opus high`."
                ),
            )
        target_tier = "default"
        raw_val = args[0].lower()
        if len(args) >= 2 and args[0].lower() in tier_env:
            target_tier = args[0].lower()
            raw_val = args[1].lower()
        if raw_val == "from_client":
            raw_val = "client"
        try:
            pref = ReasoningPreference(raw_val)
        except ValueError:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Invalid Effort",
                markdown="Choose: `off`, `client`, `low`, `medium`, `high`, `xhigh`, `max` (or `inherit` for tiers).",
            )
        allowed = (
            ROOT_REASONING_PREFERENCES
            if target_tier == "default"
            else ROUTE_REASONING_PREFERENCES
        )
        if pref not in allowed:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Unsupported Value",
                markdown=f"`{pref.value}` is only valid for tier overrides, not `default`.",
            )
        env_k = tier_env[target_tier]
        ok, detail = await backend.apply_config_values({env_k: pref.value})
        if not ok:
            return CommandResult(ok=False, command=cmd, title="Failed", markdown=detail)
        return CommandResult(
            ok=True,
            command=cmd,
            title="Reasoning Updated",
            markdown=f"Set `{env_k}` → **`{pref.value}`**.",
            mutated=True,
        )

    if cmd == "/uni-routing":
        sub = args[0].lower() if args else "status"
        if sub == "strategy" and len(args) >= 2:
            try:
                strat = SmartRoutingStrategy(args[1].lower())
            except ValueError:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Strategy",
                    markdown="Choose: `balanced`, `headroom_first`, `latency_first`, `quality_first`, `free_first`, `custom`.",
                )
            ok, detail = await backend.apply_config_values(
                {"SMART_ROUTING_STRATEGY": strat.value}
            )
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Failed", markdown=detail
                )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Strategy Updated",
                markdown=f"Smart routing strategy set to `{strat.value}`.",
                mutated=True,
            )
        if sub in {"rotation", "failover"} and len(args) >= 2:
            env_k = (
                "SMART_AUTO_KEY_ROTATION"
                if sub == "rotation"
                else "SMART_CROSS_PROVIDER_FAILOVER"
            )
            flag = args[1].lower() in {"on", "true", "1", "yes"}
            ok, detail = await backend.apply_config_values(
                {env_k: "true" if flag else "false"}
            )
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Failed", markdown=detail
                )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Routing Updated",
                markdown=f"`{env_k}` set to `{'true' if flag else 'false'}`.",
                mutated=True,
            )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Smart Routing",
            markdown=(
                "### Smart Multi-Key & Failover Routing\n"
                f"- **Profile**: `{state.routing_profile.value.upper()}`\n"
                f"- **Strategy**: `{settings.smart_routing_strategy}`\n"
                f"- **Auto Key Rotation**: `{settings.smart_auto_key_rotation}`\n"
                f"- **Cross-Provider Failover**: `{settings.smart_cross_provider_failover}`\n"
                f"- **Preemptive Headroom**: `{settings.smart_preemptive_headroom_pct}%`\n"
                f"- **Circuit Breaker Threshold**: `{settings.smart_circuit_breaker_threshold}` failures (`{settings.smart_key_cooldown_seconds}s` cooldown)\n"
                f"- **Max Failover Hops**: `{settings.smart_max_failover_hops}`\n\n"
                "Update with `/uni-routing rotation on|off`, `/uni-routing failover on|off`, or `/uni-routing strategy <mode>`."
            ),
        )

    if cmd == "/uni-profile":
        if not args:
            return CommandResult(
                ok=True,
                command=cmd,
                title="Routing Profile",
                markdown=(
                    f"Active Routing Profile: **`{state.routing_profile.value.upper()}`**\n"
                    "- `fast` — Low latency & highest headroom\n"
                    "- `smart` — Maximum reasoning & model capability\n"
                    "- `balanced` — Speed, quality & quota headroom balance\n"
                    "- `economy` — Prioritizes free/lowest-cost providers\n"
                    "- `custom` — Uses custom priority order\n\n"
                    "Switch with `/uni-profile <fast|smart|balanced|economy|custom>`."
                ),
            )
        raw_p = args[0].strip().lower()
        try:
            profile = RoutingProfile(raw_p)
        except ValueError:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Invalid Profile",
                markdown=f"Unknown profile `{raw_p}`. Choose: `fast`, `smart`, `balanced`, `economy`, or `custom`.",
            )
        strategy = routing_profile_to_strategy(profile)
        ok, detail = await backend.apply_config_values(
            {"SMART_ROUTING_STRATEGY": strategy.value}
        )
        if not ok:
            return CommandResult(ok=False, command=cmd, title="Failed", markdown=detail)
        store.mutate(lambda st: replace(st, routing_profile=profile))
        return CommandResult(
            ok=True,
            command=cmd,
            title="Routing Profile Updated",
            markdown=(
                f"Routing profile switched to **`{profile.value.upper()}`** "
                f"(strategy=`{strategy.value}`)."
            ),
            data={"profile": profile.value, "strategy": strategy.value},
            mutated=True,
        )

    if cmd == "/uni-quota":
        if args and args[0].lower() == "sync":
            await backend.refresh_models_and_quotas()
        q_tracker.flush()
        pooled = q_tracker.pooled_report(
            configured_key_counts=_configured_key_counts(settings),
            health=h_tracker,
        )
        s_raw = pooled.get("summary")
        s: JsonObject = s_raw if isinstance(s_raw, dict) else {}
        prov_rows = pooled.get("providers")
        providers = prov_rows if isinstance(prov_rows, list) else []

        lines = ["### Unified API Quota Pool"]
        lim_usd = s.get("total_limit_usd")
        rem_usd = s.get("total_remaining_usd")
        used_usd = s.get("total_used_usd")
        if isinstance(lim_usd, (int, float)) and isinstance(rem_usd, (int, float)):
            lines.append(
                f"- **Verified Account/Key Balance**: `${rem_usd:.4f}` remaining of `${lim_usd:.4f}` (`${_num_float(used_usd):.4f}` used, `{s.get('quota_usage_pct')}%`)"
            )
        else:
            lines.append(
                "- **Verified Dollar Balance**: *No official balance API on active providers (run `/uni-quota sync` or inspect rate-limit headroom below)*"
            )
        lines.extend(
            [
                f"- **Pooled Key Headroom**: `{s.get('pooled_headroom_pct', 100.0)}%` (`{s.get('configured_keys_total', 0)}` keys)",
                f"- **Requests**: `{s.get('total_requests', 0)}` (`{s.get('failed_requests', 0)}` failed)",
                f"- **Estimated Cost**: `${_num_float(s.get('estimated_cost_usd')):.4f}` *(estimated)*",
                "",
                "**Provider Quota & Headroom:**",
            ]
        )
        for p in providers:
            if not isinstance(p, dict):
                continue
            pid = str(p.get("provider_id", ""))
            desc = PROVIDER_CATALOG.get(pid)
            pname = desc.display_name if desc else pid
            src = p.get("quota_source", "estimated_usage")
            rem_u = p.get("remaining_usd")
            bal_str = (
                f" · `${rem_u:.4f}` rem" if isinstance(rem_u, (int, float)) else ""
            )
            lines.append(
                f"- **{pname}** (`{p.get('configured_keys')} key(s)`, `{p.get('status')}`): "
                f"headroom `{p.get('headroom_pct')}%`, `{p.get('requests')} req`{bal_str} `[{src}]`"
            )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Unified API Quota",
            markdown="\n".join(lines),
            data=pooled,
        )

    if cmd == "/uni-usage":
        q_tracker.flush()
        pooled = q_tracker.pooled_report(
            configured_key_counts=_configured_key_counts(settings),
            health=h_tracker,
        )
        s_raw = pooled.get("summary")
        s = s_raw if isinstance(s_raw, dict) else {}
        models_raw = pooled.get("models")
        models = models_raw if isinstance(models_raw, list) else []
        daily_raw = pooled.get("daily")
        daily = daily_raw if isinstance(daily_raw, list) else []
        today_key = datetime.now(tz=UTC).strftime("%Y-%m-%d")
        today_row = next(
            (d for d in daily if isinstance(d, dict) and d.get("date") == today_key),
            {},
        )
        lines = [
            "### Token & Request Usage Telemetry",
            (
                f"- **All-Time**: `{s.get('total_requests', 0)}` req (`{s.get('failed_requests', 0)}` failed) · "
                f"`{_format_tokens(_num_int(s.get('total_input_tokens')))}` in / "
                f"`{_format_tokens(_num_int(s.get('total_output_tokens')))}` out"
            ),
            (
                f"- **Today ({today_key})**: `{_num_int(today_row.get('requests'))}` req · "
                f"`{_format_tokens(_num_int(today_row.get('input_tokens')))}` in / "
                f"`{_format_tokens(_num_int(today_row.get('output_tokens')))}` out"
            ),
        ]
        if daily:
            lines.append("\n**Recent Daily Usage:**")
            for d in daily[-7:]:
                if isinstance(d, dict):
                    lines.append(
                        f"- `{d.get('date')}`: `{_num_int(d.get('requests'))}` req · "
                        f"`{_format_tokens(_num_int(d.get('input_tokens')) + _num_int(d.get('output_tokens')))}` tokens"
                    )
        if models:
            lines.append("\n**Top Models:**")
            for m in models[:8]:
                if isinstance(m, dict):
                    lines.append(
                        f"- `{m.get('model')}`: `{_num_int(m.get('requests'))}` req · "
                        f"`{_format_tokens(_num_int(m.get('input_tokens')))}` in / "
                        f"`{_format_tokens(_num_int(m.get('output_tokens')))}` out"
                    )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Token & Usage Stats",
            markdown="\n".join(lines),
            data=pooled,
        )

    if cmd == "/uni-cost":
        q_tracker.flush()
        pooled = q_tracker.pooled_report(
            configured_key_counts=_configured_key_counts(settings),
            health=h_tracker,
        )
        s_raw = pooled.get("summary")
        s = s_raw if isinstance(s_raw, dict) else {}
        tot_req = max(1, _num_int(s.get("total_requests")))
        est_total = _num_float(s.get("estimated_cost_usd"))
        lines = [
            "### Cost Breakdown *(Estimated from tracked token rates)*",
            f"- **Estimated Spend**: `${est_total:.4f}` (`${est_total / tot_req:.6f}` avg/req)",
        ]
        if isinstance(s.get("total_used_usd"), (int, float)):
            lines.append(
                f"- **Official Provider Billed Usage**: `${_num_float(s.get('total_used_usd')):.4f}`"
            )
        prov_rows = pooled.get("providers")
        if isinstance(prov_rows, list) and prov_rows:
            lines.append("\n**By Provider:**")
            for p in prov_rows:
                if isinstance(p, dict):
                    lines.append(
                        f"- `{p.get('provider_id')}`: `${_num_float(p.get('estimated_cost_usd')):.4f}` est (`{_num_int(p.get('requests'))}` req)"
                    )
        model_rows = pooled.get("models")
        if isinstance(model_rows, list) and model_rows:
            lines.append("\n**By Model:**")
            for m in model_rows[:8]:
                if isinstance(m, dict):
                    lines.append(
                        f"- `{m.get('model')}`: `${_num_float(m.get('estimated_cost_usd')):.4f}` est (`{_num_int(m.get('requests'))}` req)"
                    )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Estimated Cost Breakdown",
            markdown="\n".join(lines),
            data=pooled,
        )

    if cmd == "/uni-limits":
        snap = h_tracker.snapshot()
        keys_raw = snap.get("keys")
        entries = keys_raw if isinstance(keys_raw, list) else []
        lines = [
            "### Rate Limits & Key Headroom",
            (
                f"- **Healthy Keys**: `{snap.get('healthy_keys', 0)}` · "
                f"**Cooling**: `{snap.get('cooling_keys', 0)}` · "
                f"**Auth Quarantined**: `{snap.get('auth_quarantined_keys', 0)}`"
            ),
        ]
        if not entries:
            lines.append(
                "No live request rate-limit headers recorded yet; keys remain at `100.0%` baseline."
            )
        else:
            for e in entries[:25]:
                if not isinstance(e, dict):
                    continue
                cd = _num_float(e.get("cooldown_remaining_seconds"))
                cd_note = f" · cooldown `{cd:.0f}s`" if cd > 0 else ""
                lines.append(
                    f"- **{e.get('provider_id')}** Key #{e.get('api_key_number')}: "
                    f"`{e.get('status')}` · headroom `{e.get('headroom_pct')}%`{cd_note}"
                )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Rate Limits & Headroom",
            markdown="\n".join(lines),
            data=snap,
        )

    if cmd == "/uni-keys":
        lines = ["### Configured API Keys *(masked for security)*"]
        total = 0
        snap = h_tracker.snapshot()
        raw_h = snap.get("keys")
        h_map: dict[str, JsonObject] = {}
        if isinstance(raw_h, list):
            for entry in raw_h:
                if isinstance(entry, dict):
                    h_map[
                        f"{entry.get('provider_id')}:{entry.get('api_key_number')}"
                    ] = entry
        for pid, desc in sorted(PROVIDER_CATALOG.items()):
            pcfg = settings.providers.get(pid)
            keys = pcfg.api_keys if pcfg is not None else ()
            if not keys:
                continue
            for idx, secret in enumerate(keys, start=1):
                total += 1
                h = h_map.get(f"{pid}:{idx}", {})
                lines.append(
                    f"- **{desc.display_name}** Key #{idx} (`{_mask_secret(secret.get_secret_value())}`): "
                    f"`{h.get('status', 'healthy')}` · headroom `{h.get('headroom_pct', 100.0)}%`"
                )
        for cp in settings.custom_providers:
            for idx, secret in enumerate(cp.api_keys, start=1):
                total += 1
                lines.append(
                    f"- **{cp.display_name}** Key #{idx} (`{_mask_secret(secret.get_secret_value())}`)"
                )
        if not total:
            lines.append("No API keys configured yet. Run `uni setup --key <KEY>`.")
        return CommandResult(
            ok=True,
            command=cmd,
            title="API Keys",
            markdown="\n".join(lines),
            data={"total_keys": total},
        )

    if cmd == "/uni-provider":
        counts = _configured_key_counts(settings)
        if not args:
            lines = ["### Configured Providers"]
            active_pid = (
                split_provider_model_ref(settings.model)[0]
                if "/" in settings.model
                else ""
            )
            for pid, kcnt in sorted(counts.items()):
                desc = PROVIDER_CATALOG.get(pid)
                pname = desc.display_name if desc else pid
                act = " *(active)*" if pid == active_pid else ""
                lines.append(f"- `{pid}` (**{pname}**): `{kcnt}` key(s){act}")
            lines.append(
                "\nSwitch with `/uni-provider use <provider_id>` or test with `/uni-provider test <provider_id>`."
            )
            return CommandResult(
                ok=True, command=cmd, title="Providers", markdown="\n".join(lines)
            )
        sub_p = args[0].strip().lower()
        if sub_p in {"use", "switch"} and len(args) >= 2:
            target_pid = args[1].strip().lower()
            p_models = [
                r
                for r in catalog_refs
                if "/" in r and split_provider_model_ref(r)[0].lower() == target_pid
            ]
            rec_m = recommended_model_for_provider(target_pid)
            target_ref = (
                p_models[0]
                if p_models
                else (
                    rec_m
                    if (not rec_m or rec_m.startswith(f"{target_pid}/"))
                    else f"{target_pid}/{rec_m}"
                )
            )
            if not target_ref:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Provider Not Found",
                    markdown=f"Could not find a model for provider `{target_pid}`.",
                )
            prev = settings.model
            ok, detail = await backend.apply_config_values({"MODEL": target_ref})
            if not ok:
                return CommandResult(
                    ok=False, command=cmd, title="Switch Failed", markdown=detail
                )
            store.record_model_switch(
                from_model=prev,
                to_model=target_ref,
                interface=interface,
                reason=f"provider:{target_pid}",
            )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Provider Switched",
                markdown=f"Switched active model to `{target_ref}` (`{target_pid}`).",
                mutated=True,
            )
        if sub_p == "test" and len(args) >= 2:
            probe = await backend.test_provider(args[1].strip().lower())
            ok_p = bool(probe.get("ok"))
            probe_models = probe.get("models")
            model_cnt = len(probe_models) if isinstance(probe_models, list) else 0
            return CommandResult(
                ok=ok_p,
                command=cmd,
                title=f"Provider Test: {args[1].strip().lower()}",
                markdown=(
                    f"Provider `{args[1].strip().lower()}`: "
                    + (
                        f"reachable (`{model_cnt}` models)"
                        if ok_p
                        else f"failed — {probe.get('message', 'check credentials/network')}"
                    )
                ),
                data=probe,
            )
        target_pid = sub_p
        p_models = [
            r
            for r in catalog_refs
            if "/" in r and split_provider_model_ref(r)[0].lower() == target_pid
        ]
        lines = [
            f"### Provider `{target_pid}`",
            f"- Keys configured: `{counts.get(target_pid, 0)}`",
            f"- Discovered models: `{len(p_models)}`",
        ]
        for r in p_models[:12]:
            lines.append(f"  - `{r}`")
        return CommandResult(
            ok=True,
            command=cmd,
            title=f"Provider {target_pid}",
            markdown="\n".join(lines),
        )

    if cmd == "/uni-test":
        if args:
            pid = args[0].strip().lower()
            probe = await backend.test_provider(pid)
            ok_p = bool(probe.get("ok"))
            probe_models = probe.get("models")
            model_cnt = len(probe_models) if isinstance(probe_models, list) else 0
            return CommandResult(
                ok=ok_p,
                command=cmd,
                title=f"Test Provider: {pid}",
                markdown=(
                    f"- Provider `{pid}`: "
                    + (
                        f"**OK** (`{model_cnt}` models)"
                        if ok_p
                        else f"**FAILED** — {probe.get('message', 'unreachable')}"
                    )
                ),
                data=probe,
            )
        synced = await backend.refresh_models_and_quotas()
        return CommandResult(
            ok=True,
            command=cmd,
            title="Provider Connectivity Check",
            markdown=f"Tested configured providers and refreshed live catalogs/quotas: `{synced}`.",
            mutated=True,
        )

    if cmd in {"/uni-pin", "/uni-favorite"}:
        field_name = "pinned_models" if cmd == "/uni-pin" else "favorite_models"
        label = "Pinned Models" if cmd == "/uni-pin" else "Favorite Models"
        current_list: list[str] = list(
            state.pinned_models if cmd == "/uni-pin" else state.favorite_models
        )
        if not args or args[0].lower() == "list":
            lines = [f"### {label}"]
            if not current_list:
                lines.append(
                    f"None yet. Add one with `{cmd} add <model|alias>` or `{cmd} <model>`."
                )
            else:
                lines.extend(f"- `{m}`" for m in current_list)
            return CommandResult(
                ok=True, command=cmd, title=label, markdown="\n".join(lines)
            )
        sub = args[0].lower()
        remove_mode = sub in {"remove", "rm", "del"}
        target_q = " ".join(
            args[1:] if (sub in {"add", "remove", "rm", "del"}) else args
        )
        res = resolve_model_query(
            target_q,
            settings=settings,
            state=state,
            catalog_refs=catalog_refs,
            model_infos=model_infos,
            health=h_tracker,
        )
        chosen = res.resolved_ref or (target_q.strip() if remove_mode else None)
        if not chosen:
            return CommandResult(
                ok=False, command=cmd, title="Model Not Found", markdown=res.explanation
            )
        new_list = (
            [m for m in current_list if m != chosen]
            if remove_mode
            else ([chosen, *[m for m in current_list if m != chosen]])
        )
        if field_name == "pinned_models":
            store.mutate(lambda st: replace(st, pinned_models=new_list))
        else:
            store.mutate(lambda st: replace(st, favorite_models=new_list))
        verb = "Removed" if remove_mode else "Added"
        return CommandResult(
            ok=True,
            command=cmd,
            title=label,
            markdown=f"{verb} `{chosen}` {'from' if remove_mode else 'to'} {label.lower()}.",
            mutated=True,
        )

    if cmd == "/uni-recent":
        lines = ["### Recent Models"]
        if not state.recent_models:
            lines.append(f"- `{settings.model}` *(current)*")
        else:
            lines.extend(f"- `{m}`" for m in state.recent_models)
        return CommandResult(
            ok=True, command=cmd, title="Recent Models", markdown="\n".join(lines)
        )

    if cmd == "/uni-compare":
        if len(args) < 2:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Compare Usage",
                markdown="Usage: `/uni-compare <model_or_alias_a> <model_or_alias_b>`",
            )
        ra = resolve_model_query(
            args[0],
            settings=settings,
            state=state,
            catalog_refs=catalog_refs,
            model_infos=model_infos,
            health=h_tracker,
        )
        rb = resolve_model_query(
            args[1],
            settings=settings,
            state=state,
            catalog_refs=catalog_refs,
            model_infos=model_infos,
            health=h_tracker,
        )
        ref_a = ra.resolved_ref or args[0]
        ref_b = rb.resolved_ref or args[1]
        comp = compare_two_models(
            ref_a, ref_b, model_infos=model_infos, health=h_tracker
        )
        a_d, b_d = comp[ref_a], comp[ref_b]
        md = (
            f"### Model Comparison\n"
            f"| Metric | `{ref_a}` | `{ref_b}` |\n"
            f"|---|---|---|\n"
            f"| Quality Tier Score | {a_d['quality_score']} | {b_d['quality_score']} |\n"
            f"| Context Window | {a_d['context_window'] or 'unknown'} | {b_d['context_window'] or 'unknown'} |\n"
            f"| Thinking | {a_d['thinking']} | {b_d['thinking']} |\n"
            f"| Key Headroom | {a_d['headroom_pct']}% | {b_d['headroom_pct']}% |\n"
            f"| Est. Input / 1M | ${a_d['est_input_per_1m_usd']} | ${b_d['est_input_per_1m_usd']} |\n"
            f"| Est. Output / 1M | ${a_d['est_output_per_1m_usd']} | ${b_d['est_output_per_1m_usd']} |"
        )
        return CommandResult(ok=True, command=cmd, title="Compare Models", markdown=md)

    if cmd == "/uni-history":
        lines = ["### Model Switch History"]
        if not state.history:
            lines.append("No model switches recorded yet.")
        else:
            for item in reversed(state.history[-15:]):
                ts = datetime.fromtimestamp(item.timestamp, tz=UTC).strftime(
                    "%H:%M:%S UTC"
                )
                lines.append(
                    f"- `{ts}` [{item.interface}] `{item.from_model}` → `{item.to_model}` ({item.reason})"
                )
        return CommandResult(
            ok=True, command=cmd, title="Switch History", markdown="\n".join(lines)
        )

    if cmd == "/uni-alerts":
        sub = args[0].lower() if args else "list"
        if sub == "on":
            store.mutate(lambda st: replace(st, alerts_enabled=True))
            return CommandResult(
                ok=True,
                command=cmd,
                title="Alerts",
                markdown="Quota & error alerts enabled.",
                mutated=True,
            )
        if sub == "off":
            store.mutate(lambda st: replace(st, alerts_enabled=False))
            return CommandResult(
                ok=True,
                command=cmd,
                title="Alerts",
                markdown="Quota & error alerts disabled.",
                mutated=True,
            )
        if sub == "clear":
            q_tracker.clear_alerts()
            return CommandResult(
                ok=True,
                command=cmd,
                title="Alerts",
                markdown="Cleared alert history.",
                mutated=True,
            )
        if sub == "threshold" and len(args) >= 2:
            try:
                pct = max(1, min(90, int(args[1])))
            except ValueError:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Threshold",
                    markdown="Pass an integer percent between 1 and 90.",
                )
            store.mutate(lambda st: replace(st, low_quota_threshold_pct=pct))
            return CommandResult(
                ok=True,
                command=cmd,
                title="Alerts",
                markdown=f"Low-quota alert threshold set to `{pct}%`.",
                mutated=True,
            )
        pooled = q_tracker.pooled_report(
            configured_key_counts=_configured_key_counts(settings), health=h_tracker
        )
        alerts_raw = pooled.get("alerts")
        alerts = alerts_raw if isinstance(alerts_raw, list) else []
        lines = [
            f"### Intelligent Alerts (`{'ON' if state.alerts_enabled else 'OFF'}`, threshold `{state.low_quota_threshold_pct}%`, cooldown `{state.alert_cooldown_seconds}s`)"
        ]
        if not alerts:
            lines.append("No active alerts.")
        else:
            for al in alerts[:10]:
                if isinstance(al, dict):
                    lines.append(
                        f"- **[{al.get('severity', 'info')}]** {al.get('message')}"
                    )
        return CommandResult(
            ok=True, command=cmd, title="Alerts", markdown="\n".join(lines)
        )

    if cmd == "/uni-reset":
        scope = args[0].lower() if args else "health"
        cleared: list[str] = []
        if scope in {"health", "keys", "all"}:
            await backend.reset_key_health()
            cleared.append("key cooldowns & circuits")
        if scope in {"alerts", "all"}:
            q_tracker.clear_alerts()
            cleared.append("alert history")
        if scope in {"history", "all"}:
            store.mutate(lambda st: replace(st, history=[], previous_model=None))
            cleared.append("switch history")
        if not cleared:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Unknown Reset Scope",
                markdown="Use `/uni-reset [health|alerts|history|all]`.",
            )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Runtime Reset",
            markdown=f"Reset completed: {', '.join(cleared)}.",
            mutated=True,
        )

    if cmd == "/uni-sync":
        synced = await backend.refresh_models_and_quotas()
        return CommandResult(
            ok=True,
            command=cmd,
            title="Sync Completed",
            markdown=f"Synchronized model catalog and provider balances: `{synced}`.",
            mutated=True,
        )

    if cmd == "/uni-logs":
        n = 20
        if args:
            with contextlib.suppress(ValueError):
                n = max(1, min(100, int(args[0])))
        lines_list = backend.recent_log_lines(n)
        body = "\n".join(lines_list) if lines_list else "No recent server log entries."
        return CommandResult(
            ok=True,
            command=cmd,
            title="Recent Logs",
            markdown=f"### Recent Server Logs\n```\n{body}\n```",
        )

    if cmd == "/uni-settings":
        arg_list = args[1:] if (args and args[0].lower() == "set") else list(args)
        if len(arg_list) >= 2:
            key_s = arg_list[0].lower()
            val_s = arg_list[1].lower()
            bool_v = val_s in {"on", "true", "1", "yes", "enable"}
            if key_s in {"inline-commands", "inline", "inline-cmd"}:
                store.mutate(lambda st: replace(st, proxy_inline_commands=bool_v))
                return CommandResult(
                    ok=True,
                    command=cmd,
                    title="Settings Updated",
                    markdown=f"Proxy inline `/uni-*` fast-path set to `{'ON' if bool_v else 'OFF'}`.",
                    mutated=True,
                )
            if key_s == "alerts":
                store.mutate(lambda st: replace(st, alerts_enabled=bool_v))
                return CommandResult(
                    ok=True,
                    command=cmd,
                    title="Settings Updated",
                    markdown=f"Usage & health alerts set to `{'ON' if bool_v else 'OFF'}`.",
                    mutated=True,
                )
            if key_s == "threshold":
                with contextlib.suppress(ValueError):
                    pct = max(1, min(90, int(val_s)))
                    store.mutate(lambda st: replace(st, low_quota_threshold_pct=pct))
                    return CommandResult(
                        ok=True,
                        command=cmd,
                        title="Settings Updated",
                        markdown=f"Low-quota alert threshold set to `{pct}%`.",
                        mutated=True,
                    )
            if key_s == "cooldown":
                with contextlib.suppress(ValueError):
                    secs = max(10, min(86400, int(val_s)))
                    store.mutate(lambda st: replace(st, alert_cooldown_seconds=secs))
                    return CommandResult(
                        ok=True,
                        command=cmd,
                        title="Settings Updated",
                        markdown=f"Alert cooldown set to `{secs}s`.",
                        mutated=True,
                    )
            if key_s in {"rotation", "failover"}:
                env_k = (
                    "SMART_AUTO_KEY_ROTATION"
                    if key_s == "rotation"
                    else "SMART_CROSS_PROVIDER_FAILOVER"
                )
                ok, detail = await backend.apply_config_values(
                    {env_k: "true" if bool_v else "false"}
                )
                return CommandResult(
                    ok=ok,
                    command=cmd,
                    title="Settings Updated" if ok else "Failed",
                    markdown=f"`{env_k}` set to `{'true' if bool_v else 'false'}`."
                    if ok
                    else detail,
                    mutated=ok,
                )
            if key_s == "autostart":
                res = backend.configure_autostart(enabled=bool_v)
                return CommandResult(
                    ok=True,
                    command=cmd,
                    title="Settings Updated",
                    markdown=f"Login auto-start set to `{'ON' if res.get('autostart_on_login') else 'OFF'}`.",
                    mutated=True,
                )
            if key_s == "background":
                if val_s not in {"silent", "tray", "terminal"}:
                    return CommandResult(
                        ok=False,
                        command=cmd,
                        title="Invalid Mode",
                        markdown="Background mode must be `silent`, `tray`, or `terminal`.",
                    )
                res = backend.configure_autostart(mode=val_s)
                return CommandResult(
                    ok=True,
                    command=cmd,
                    title="Settings Updated",
                    markdown=f"Background mode set to `{res.get('background_mode', val_s)}`.",
                    mutated=True,
                )
        return CommandResult(
            ok=True,
            command=cmd,
            title="Uni-Claude Settings",
            markdown=(
                "### Uni-Claude Settings\n"
                f"- `MODEL`: `{settings.model}`\n"
                f"- `REASONING_POLICY`: `{settings.reasoning_policy.value}`\n"
                f"- `SMART_ROUTING_STRATEGY`: `{settings.smart_routing_strategy}`\n"
                f"- `SMART_AUTO_KEY_ROTATION`: `{settings.smart_auto_key_rotation}` · `FAILOVER`: `{settings.smart_cross_provider_failover}`\n"
                f"- `routing_profile`: `{state.routing_profile.value}`\n"
                f"- `background_mode`: `{state.background_mode.value}` · `autostart`: `{state.autostart_on_login}`\n"
                f"- `proxy_inline_commands`: `{state.proxy_inline_commands}` · `alerts`: `{state.alerts_enabled}`\n"
                f"- Config `.env`: `{managed_env_path()}`\n\n"
                "Modify: `/uni-settings inline-commands|alerts|rotation|failover|autostart on|off`, `/uni-settings background silent|tray|terminal`."
            ),
        )

    if cmd == "/uni-doctor":
        counts = _configured_key_counts(settings)
        snap = h_tracker.snapshot()
        return CommandResult(
            ok=True,
            command=cmd,
            title="Diagnostics",
            markdown=(
                "### Uni-Claude Doctor Summary\n"
                f"- Active Model: `{settings.model}`\n"
                f"- Providers Configured: `{len(counts)}` (`{sum(counts.values())}` keys)\n"
                f"- Healthy Keys: `{snap.get('healthy_keys', 0)}` · Cooling Keys: `{snap.get('cooling_keys', 0)}`\n"
                f"- Managed `.env`: `{managed_env_path()}`\n"
                "- Run `uni doctor` in terminal for deep binary/port/harness probes."
            ),
        )

    if cmd == "/uni-backup":
        bdir = backups_dir_path()
        if args and args[0].lower() == "list":
            files = sorted(bdir.glob("*.json")) if bdir.is_dir() else []
            lines = ["### Available Config Backups"]
            if not files:
                lines.append("No backups created yet. Run `/uni-backup` to create one.")
            else:
                lines.extend(f"- `{f.stem}` (`{f}`)" for f in reversed(files[-15:]))
            return CommandResult(
                ok=True, command=cmd, title="Backups", markdown="\n".join(lines)
            )
        raw_name = (
            args[0].strip()
            if args
            else f"backup-{datetime.now(tz=UTC).strftime('%Y%m%d-%H%M%S')}"
        )
        if not _BACKUP_NAME_RE.match(raw_name):
            return CommandResult(
                ok=False,
                command=cmd,
                title="Invalid Backup Name",
                markdown="Use alphanumeric characters, `.`, `_`, or `-` only.",
            )
        safe_env: dict[str, JsonValue] = {
            "MODEL": settings.model,
            "REASONING_POLICY": settings.reasoning_policy.value,
            "REASONING_FABLE": settings.reasoning_fable.value,
            "REASONING_OPUS": settings.reasoning_opus.value,
            "REASONING_SONNET": settings.reasoning_sonnet.value,
            "REASONING_HAIKU": settings.reasoning_haiku.value,
            "SMART_ROUTING_STRATEGY": str(settings.smart_routing_strategy),
            "SMART_AUTO_KEY_ROTATION": "true"
            if settings.smart_auto_key_rotation
            else "false",
            "SMART_CROSS_PROVIDER_FAILOVER": "true"
            if settings.smart_cross_provider_failover
            else "false",
            "SMART_PREEMPTIVE_HEADROOM_PCT": str(
                settings.smart_preemptive_headroom_pct
            ),
            "SMART_CIRCUIT_BREAKER_THRESHOLD": str(
                settings.smart_circuit_breaker_threshold
            ),
            "SMART_KEY_COOLDOWN_SECONDS": str(settings.smart_key_cooldown_seconds),
            "SMART_MAX_FAILOVER_HOPS": str(settings.smart_max_failover_hops),
            "SMART_SAFE_FAILOVER_ON_AUTH": "true"
            if settings.smart_safe_failover_on_auth
            else "false",
        }
        if settings.model_fable:
            safe_env["MODEL_FABLE"] = settings.model_fable
        if settings.model_opus:
            safe_env["MODEL_OPUS"] = settings.model_opus
        if settings.model_sonnet:
            safe_env["MODEL_SONNET"] = settings.model_sonnet
        if settings.model_haiku:
            safe_env["MODEL_HAIKU"] = settings.model_haiku
        if settings.model_fallbacks:
            safe_env["MODEL_FALLBACKS"] = json.dumps(
                [fb.model_dump(mode="json") for fb in settings.model_fallbacks],
                ensure_ascii=False,
                separators=(",", ":"),
            )
        target = bdir / f"{raw_name}.json"
        bundle: JsonObject = {
            "created_at_utc": datetime.now(tz=UTC).isoformat(),
            "includes_secrets": False,
            "safe_env": safe_env,
            "ecosystem": state.to_json(),
        }
        write_json_object_atomic(target, bundle)
        return CommandResult(
            ok=True,
            command=cmd,
            title="Backup Created",
            markdown=(
                f"Saved secret-safe configuration & alias backup `{raw_name}` to `{target}`.\n"
                f"- Restore anytime with `/uni-restore {raw_name}`"
            ),
            data={"path": str(target), "name": raw_name},
            mutated=True,
        )

    if cmd == "/uni-restore":
        bdir = backups_dir_path()
        files = sorted(bdir.glob("*.json")) if bdir.is_dir() else []
        if not args:
            lines = ["### Restore Backup"]
            if not files:
                lines.append("No backups found. Run `/uni-backup` first.")
            else:
                lines.append("Run `/uni-restore <name|latest>`:")
                lines.extend(f"- `{f.stem}`" for f in reversed(files[-10:]))
            return CommandResult(
                ok=True, command=cmd, title="Restore Backup", markdown="\n".join(lines)
            )
        chosen_name = args[0].strip()
        target_path: Path | None = None
        if chosen_name.lower() == "latest":
            if files:
                target_path = files[-1]
        elif _BACKUP_NAME_RE.match(chosen_name):
            cand = bdir / f"{chosen_name}.json"
            if cand.is_file():
                target_path = cand
        if target_path is None:
            return CommandResult(
                ok=False,
                command=cmd,
                title="Backup Not Found",
                markdown=f"Could not find backup `{chosen_name}` under `{bdir}`.",
            )
        raw_doc = read_json_object_safe(target_path)
        eco_raw = raw_doc.get("ecosystem")
        if isinstance(eco_raw, dict):
            aliases_in = eco_raw.get("aliases")
            clean_aliases: dict[str, str] = (
                {
                    ak: av
                    for ak, av in aliases_in.items()
                    if isinstance(ak, str) and isinstance(av, str)
                }
                if isinstance(aliases_in, dict)
                else {}
            )
            prof_raw = eco_raw.get("routing_profile")
            prof_val = state.routing_profile
            if isinstance(prof_raw, str):
                with contextlib.suppress(ValueError):
                    prof_val = RoutingProfile(prof_raw.lower())
            store.mutate(
                lambda st: replace(
                    st,
                    aliases=clean_aliases or st.aliases,
                    routing_profile=prof_val,
                )
            )
        safe_raw = raw_doc.get("safe_env")
        restored_keys = 0
        if isinstance(safe_raw, dict):
            updates: dict[str, str] = {}
            for k in _SAFE_BACKUP_KEYS:
                v = safe_raw.get(k)
                if isinstance(v, str):
                    updates[k] = v
            if updates:
                ok, detail = await backend.apply_config_values(updates)
                if not ok:
                    return CommandResult(
                        ok=False,
                        command=cmd,
                        title="Restore Failed",
                        markdown=f"Restored aliases/state, but `.env` apply failed: {detail}",
                    )
                restored_keys = len(updates)
        return CommandResult(
            ok=True,
            command=cmd,
            title="Backup Restored",
            markdown=f"Restored `{target_path.stem}` (`{restored_keys}` routing settings + aliases synced).",
            data={"path": str(target_path), "restored_settings": restored_keys},
            mutated=True,
        )

    if cmd in {"/uni-autostart", "/uni-shims"}:
        if not args or args[0].lower() == "status":
            st = backend.autostart_info()
            harnesses_raw = st.get("harnesses")
            shims_str = (
                ", ".join(
                    f"`{k}`={'ON' if v else 'off'}"
                    for k, v in sorted(harnesses_raw.items())
                )
                if isinstance(harnesses_raw, dict)
                else "none"
            )
            return CommandResult(
                ok=True,
                command=cmd,
                title="Auto-Start & Shims",
                markdown=(
                    "### Silent Background & Harness Auto-Start\n"
                    f"- **Login Auto-Start**: `{st.get('autostart_on_login', False)}`\n"
                    f"- **Background Mode**: `{st.get('background_mode', 'silent')}`\n"
                    f"- **Shims Directory**: `{st.get('shims_dir', '')}`\n"
                    f"- **Target Shims**: {shims_str}\n\n"
                    "Toggle with `/uni-autostart on|off`, `/uni-autostart mode silent|tray|terminal`, or `/uni-shims <harness> on|off`."
                ),
                data=st,
            )
        sub = args[0].lower()
        if sub in {"on", "off", "enable", "disable"}:
            res = backend.configure_autostart(enabled=sub in {"on", "enable"})
            return CommandResult(
                ok=True,
                command=cmd,
                title="Auto-Start Updated",
                markdown=f"OS login auto-start set to `{'ON' if res.get('autostart_on_login') else 'OFF'}`.",
                data=res,
                mutated=True,
            )
        if sub == "mode" and len(args) >= 2:
            m_val = args[1].lower()
            if m_val not in {"silent", "tray", "terminal"}:
                return CommandResult(
                    ok=False,
                    command=cmd,
                    title="Invalid Mode",
                    markdown="Choose mode: `silent`, `tray`, or `terminal`.",
                )
            res = backend.configure_autostart(mode=m_val)
            return CommandResult(
                ok=True,
                command=cmd,
                title="Background Mode Updated",
                markdown=f"Background launch mode set to `{res.get('background_mode', m_val)}`.",
                data=res,
                mutated=True,
            )
        # Support `/uni-shims claude on` OR `/uni-autostart shim claude on`
        shim_args = args[1:] if sub == "shim" else list(args)
        if len(shim_args) >= 2:
            h_id = shim_args[0].lower()
            h_on = shim_args[1].lower() in {"on", "true", "1", "yes", "enable"}
            res = backend.configure_autostart(shims={h_id: h_on})
            return CommandResult(
                ok=True,
                command=cmd,
                title="Harness Shim Updated",
                markdown=f"Auto-start shim for `{h_id}` set to `{'ON' if h_on else 'OFF'}`.",
                data=res,
                mutated=True,
            )
        return CommandResult(
            ok=False,
            command=cmd,
            title="Auto-Start Usage",
            markdown="Use `/uni-autostart [status|on|off|mode silent|tray|terminal|shim <agent> on|off]` or `/uni-shims <agent> on|off`.",
        )

    if cmd in {"/uni-shortcuts", "/uni-quick"}:
        return CommandResult(
            ok=True,
            command=cmd,
            title="Quick Actions & Shortcuts",
            markdown=(
                "### Quick Actions & Shortcuts\n"
                "- `Ctrl+K` / `Cmd+K`: Open Command Palette in Web Admin UI\n"
                "- `/um <query|auto|previous>`: Instant model switch\n"
                "- `/uq`: Pooled API quota & usage\n"
                "- `/us`: Live status\n"
                "- `/uh`: Command help\n"
                f"- Web Panel: `{local_admin_url(settings)}`"
            ),
        )

    return CommandResult(
        ok=True,
        command=cmd,
        title="Command Completed",
        markdown=f"Executed `{cmd}`.",
    )

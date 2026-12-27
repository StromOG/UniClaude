"""Model alias resolution, capability comparison, and intelligent profile selection."""

from dataclasses import dataclass

from uni_claude.application.model_metadata import ProviderModelInfo
from uni_claude.config.model_refs import split_provider_model_ref
from uni_claude.config.settings import Settings
from uni_claude.core.ecosystem_state import (
    EcosystemState,
    RoutingProfile,
    routing_profile_to_strategy,
)
from uni_claude.core.quota_tracker import estimate_cost_usd
from uni_claude.core.smart_routing import (
    KeyHealthTracker,
    global_key_health_tracker,
    model_quality_score,
)


@dataclass(frozen=True, slots=True)
class ModelResolutionResult:
    """Explicit outcome of resolving a model name, alias, or semantic tag."""

    resolved_ref: str | None
    matched_by: str
    explanation: str
    suggestions: tuple[str, ...] = ()


def semantic_role_candidates(
    settings: Settings,
    state: EcosystemState,
) -> dict[str, str]:
    """Return effective built-in + custom alias bindings for display and lookup."""
    merged: dict[str, str] = {}
    if settings.model:
        merged["default"] = settings.model
        merged["balanced"] = settings.model
    if settings.model_opus:
        merged["opus"] = settings.model_opus
        merged["smart"] = settings.model_opus
    elif settings.model_fable:
        merged["smart"] = settings.model_fable
    if settings.model_sonnet:
        merged["sonnet"] = settings.model_sonnet
        merged["coding"] = settings.model_sonnet
    elif settings.model:
        merged["coding"] = settings.model
    if settings.model_haiku:
        merged["haiku"] = settings.model_haiku
        merged["fast"] = settings.model_haiku
        merged["cheap"] = settings.model_haiku
    if settings.model_fable:
        merged["fable"] = settings.model_fable

    if state.default_alias and state.default_alias in state.aliases:
        merged["default"] = state.aliases[state.default_alias]
    merged.update(state.aliases)
    return merged


def _split_ref(ref: str) -> tuple[str, str]:
    if "/" not in ref:
        return "", ref
    return split_provider_model_ref(ref)


def _info_for_ref(
    ref: str,
    model_infos: dict[str, ProviderModelInfo],
) -> ProviderModelInfo | None:
    if ref in model_infos:
        return model_infos[ref]
    _, raw = _split_ref(ref)
    return model_infos.get(raw)


def _rank_catalog_for_profile(
    catalog_refs: list[str],
    *,
    profile: RoutingProfile,
    model_infos: dict[str, ProviderModelInfo],
    health: KeyHealthTracker,
    settings: Settings,
) -> list[tuple[str, float, float]]:
    """Return sorted `(ref, score, headroom_pct)` tuples without fabricating availability."""
    strategy = routing_profile_to_strategy(profile)
    scored: list[tuple[str, float, float]] = []
    for idx, ref in enumerate(catalog_refs):
        pid, model_id = _split_ref(ref)
        pcfg = settings.providers.get(pid)
        key_count = len(pcfg.api_keys) if pcfg is not None else 0
        best_sort: tuple[int, float, int] | None = None
        best_headroom = 100.0
        for knum in range(1, max(1, key_count) + 1):
            info = _info_for_ref(ref, model_infos)
            key = health.candidate_sort_key(
                provider_id=pid,
                api_key_number=knum,
                model_id=model_id,
                strategy=strategy,
                original_index=idx,
                is_primary_model=(ref == settings.model),
                preemptive_headroom_pct=settings.smart_preemptive_headroom_pct,
                context_window_tokens=info.context_window_tokens if info else None,
                supports_thinking=info.supports_thinking if info else None,
            )
            if best_sort is None or key > best_sort:
                best_sort = key
                best_headroom = round(health.headroom_ratio(pid, knum) * 100.0, 1)
        if best_sort is None:
            continue
        health_tier, weight, _ = best_sort
        info = _info_for_ref(ref, model_infos)
        # Apply profile-specific adjustments cleanly on top of telemetry score.
        if profile is RoutingProfile.FAST:
            low = model_id.lower()
            if any(tok in low for tok in ("flash", "mini", "haiku", "8b", "groq")):
                weight += 18.0
        elif profile is RoutingProfile.ECONOMY:
            est = estimate_cost_usd(pid, model_id, 1000, 500)
            if est == 0.0:
                weight += 25.0
            else:
                weight -= min(30.0, est * 1000.0)
        elif profile is RoutingProfile.SMART and info and info.supports_thinking:
            weight += 10.0
        scored.append((ref, (health_tier * 1000.0) + weight, best_headroom))

    scored.sort(key=lambda item: item[1], reverse=True)
    return scored


def select_auto_model(
    *,
    settings: Settings,
    state: EcosystemState,
    catalog_refs: list[str],
    model_infos: dict[str, ProviderModelInfo],
    health: KeyHealthTracker | None = None,
    provider_filter: str | None = None,
) -> ModelResolutionResult:
    """Choose the best available model according to routing profile and real key headroom."""
    tracker = health or global_key_health_tracker()
    pool = list(dict.fromkeys(catalog_refs))
    if settings.model and settings.model not in pool:
        pool.insert(0, settings.model)
    if provider_filter:
        pf = provider_filter.strip().lower()
        pool = [ref for ref in pool if _split_ref(ref)[0].lower() == pf]
    if not pool:
        return ModelResolutionResult(
            resolved_ref=None,
            matched_by="auto",
            explanation="No discovered models match your current provider/pool.",
        )

    if state.routing_profile is RoutingProfile.CUSTOM and state.custom_routing_priority:
        pool_set = set(pool)
        for preferred in state.custom_routing_priority:
            if preferred in pool_set:
                return ModelResolutionResult(
                    resolved_ref=preferred,
                    matched_by="auto:custom",
                    explanation=f"Selected `{preferred}` from your Custom profile priority list.",
                )

    ranked = _rank_catalog_for_profile(
        pool,
        profile=state.routing_profile,
        model_infos=model_infos,
        health=tracker,
        settings=settings,
    )
    if not ranked:
        return ModelResolutionResult(
            resolved_ref=None,
            matched_by="auto",
            explanation="No healthy models available for auto-selection.",
        )
    chosen, _, headroom_pct = ranked[0]
    info = _info_for_ref(chosen, model_infos)
    ctx_note = (
        f", {info.context_window_tokens // 1000}K ctx"
        if info and info.context_window_tokens
        else ""
    )
    return ModelResolutionResult(
        resolved_ref=chosen,
        matched_by=f"auto:{state.routing_profile.value}",
        explanation=(
            f"Auto-selected `{chosen}` under `{state.routing_profile.value.upper()}` profile "
            f"(key headroom {headroom_pct}%{ctx_note})."
        ),
        suggestions=tuple(ref for ref, _, _ in ranked[1:4]),
    )


def resolve_model_query(
    query: str,
    *,
    settings: Settings,
    state: EcosystemState,
    catalog_refs: list[str],
    model_infos: dict[str, ProviderModelInfo],
    provider_filter: str | None = None,
    health: KeyHealthTracker | None = None,
) -> ModelResolutionResult:
    """Resolve an explicit model query, alias, `previous`, or `auto` without unintended fallback."""
    cleaned = query.strip()
    if not cleaned:
        return ModelResolutionResult(
            resolved_ref=None,
            matched_by="empty",
            explanation="Provide a model name, alias, `previous`, or `auto`.",
        )

    low = cleaned.lower()
    if low == "previous":
        if state.previous_model:
            return ModelResolutionResult(
                resolved_ref=state.previous_model,
                matched_by="previous",
                explanation=f"Restored previous active model `{state.previous_model}`.",
            )
        return ModelResolutionResult(
            resolved_ref=None,
            matched_by="previous",
            explanation="No previous model has been recorded in switch history yet.",
        )

    if low == "auto":
        return select_auto_model(
            settings=settings,
            state=state,
            catalog_refs=catalog_refs,
            model_infos=model_infos,
            health=health,
            provider_filter=provider_filter,
        )

    aliases = semantic_role_candidates(settings, state)
    if low in aliases:
        target = aliases[low]
        pid, _ = _split_ref(target)
        if provider_filter and pid.lower() != provider_filter.strip().lower():
            return ModelResolutionResult(
                resolved_ref=None,
                matched_by="alias_provider_mismatch",
                explanation=f"Alias `{low}` points to `{target}` which is not under provider `{provider_filter}`.",
            )
        return ModelResolutionResult(
            resolved_ref=target,
            matched_by=f"alias:{low}",
            explanation=f"Resolved alias `{low}` -> `{target}`.",
        )

    pool = list(dict.fromkeys(catalog_refs))
    if settings.model and settings.model not in pool:
        pool.append(settings.model)
    if provider_filter:
        pf = provider_filter.strip().lower()
        pool = [ref for ref in pool if _split_ref(ref)[0].lower() == pf]

    # 1) Exact match (case-insensitive) on full ref or bare model id
    for ref in pool:
        if ref.lower() == low:
            return ModelResolutionResult(
                resolved_ref=ref,
                matched_by="exact",
                explanation=f"Matched `{ref}`.",
            )
    bare_exact = [ref for ref in pool if _split_ref(ref)[1].lower() == low]
    if len(bare_exact) == 1:
        return ModelResolutionResult(
            resolved_ref=bare_exact[0],
            matched_by="exact_model_id",
            explanation=f"Matched `{bare_exact[0]}`.",
        )
    if len(bare_exact) > 1:
        return ModelResolutionResult(
            resolved_ref=None,
            matched_by="ambiguous",
            explanation=(
                f"Multiple providers offer `{cleaned}`. Specify `provider/model` cleanly:"
            ),
            suggestions=tuple(bare_exact[:6]),
        )

    # 2) If user supplied an explicit provider/model format directly, validate provider exists
    if "/" in cleaned:
        pid, _ = _split_ref(cleaned)
        pcfg = settings.providers.get(pid)
        has_keys = bool(pcfg.api_keys) if pcfg is not None else False
        if has_keys or provider_filter is None:
            from uni_claude.config.provider_catalog import PROVIDER_CATALOG

            is_custom = any(cp.provider_id == pid for cp in settings.custom_providers)
            if pid in PROVIDER_CATALOG or is_custom:
                return ModelResolutionResult(
                    resolved_ref=cleaned,
                    matched_by="explicit_ref",
                    explanation=f"Selected explicit model ref `{cleaned}`.",
                )

    # 3) Substring match — never silently switch if ambiguous; return clear choices
    matches = [ref for ref in pool if low in ref.lower()]
    if len(matches) == 1:
        return ModelResolutionResult(
            resolved_ref=matches[0],
            matched_by="unique_substring",
            explanation=f"Matched `{matches[0]}`.",
        )
    if len(matches) > 1:
        matches.sort(
            key=lambda ref: (
                0 if _split_ref(ref)[1].lower().startswith(low) else 1,
                len(ref),
            )
        )
        # Prefer unambiguous prefix match ONLY if single top-tier exact name token; otherwise list suggestions
        return ModelResolutionResult(
            resolved_ref=None,
            matched_by="ambiguous",
            explanation=(
                f"`{cleaned}` matched {len(matches)} models. Specify a full ref or add an alias:"
            ),
            suggestions=tuple(matches[:6]),
        )

    close = [
        ref
        for ref in pool
        if any(
            tok in ref.lower() for tok in low.replace("-", " ").split() if len(tok) >= 3
        )
    ][:5]
    return ModelResolutionResult(
        resolved_ref=None,
        matched_by="not_found",
        explanation=f"No model or alias matching `{cleaned}` was found (no fallback applied).",
        suggestions=tuple(close),
    )


def compare_two_models(
    ref_a: str,
    ref_b: str,
    *,
    model_infos: dict[str, ProviderModelInfo],
    health: KeyHealthTracker | None = None,
) -> dict[str, dict[str, object]]:
    """Build structured side-by-side capability and cost comparison for two model refs."""
    tracker = health or global_key_health_tracker()
    out: dict[str, dict[str, object]] = {}
    for ref in (ref_a, ref_b):
        pid, model_id = _split_ref(ref)
        info = _info_for_ref(ref, model_infos)
        headroom = round(tracker.headroom_ratio(pid, 1) * 100.0, 1)
        quality = model_quality_score(
            pid,
            model_id,
            context_window_tokens=info.context_window_tokens if info else None,
            supports_thinking=info.supports_thinking if info else None,
        )
        est_1m_in = round(estimate_cost_usd(pid, model_id, 1_000_000, 0), 4)
        est_1m_out = round(estimate_cost_usd(pid, model_id, 0, 1_000_000), 4)
        out[ref] = {
            "provider_id": pid,
            "model_id": model_id,
            "quality_score": quality,
            "context_window": info.context_window_tokens if info else None,
            "max_output": info.max_output_tokens if info else None,
            "thinking": info.supports_thinking if info else None,
            "headroom_pct": headroom,
            "est_input_per_1m_usd": est_1m_in,
            "est_output_per_1m_usd": est_1m_out,
        }
    return out

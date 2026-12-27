"""Model-list response construction for Uni-Claude clients."""

from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field

from uni_claude.application.model_catalog import (
    ModelCatalog,
    context_window_for_client,
    read_model_catalog,
)
from uni_claude.application.ports import ModelCatalogPort
from uni_claude.application.routing import supports_native_messages
from uni_claude.config.constants import ANTHROPIC_DEFAULT_MAX_OUTPUT_TOKENS
from uni_claude.config.model_refs import configured_chat_model_refs
from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.config.settings import Settings
from uni_claude.core.gateway_model_ids import (
    desktop_model_id,
    gateway_model_id,
    no_thinking_gateway_model_id,
)
from uni_claude.core.model_capabilities import ModelInputModality
from uni_claude.core.smart_routing import (
    global_key_health_tracker,
    model_quality_score,
)

DISCOVERED_MODEL_CREATED_AT = "1970-01-01T00:00:00Z"
# Keep clients waiting while Uni-Claude owns transport retries and cancellation.
_INFERENCE_IDLE_TIMEOUT_SECONDS = 2_147_483
_REASONING_EFFORTS = ("none", "minimal", "low", "medium", "high", "xhigh", "max")
_CLAUDE_PICKER_MAX_MODELS = 15
_SMALL_CATALOG_PRESERVE_THRESHOLD = 5
_NON_CODING_MODEL_TOKENS = (
    "embed",
    "rerank",
    "whisper",
    "tts",
    "realtime",
    "imagen",
    "lyria",
    "veo",
    "flux",
    "dall-e",
    "sora",
    "moderation",
    "transcribe",
    "bge-",
    "guard",
    "shield",
    "ocr",
    "nemotron-parse",
    "audio-",
    "speech",
)


class ModelCatalogView(StrEnum):
    """Client-specific projections of the application model inventory."""

    CLAUDE = "claude"
    CLAUDE_DESKTOP = "claude-desktop"
    MESSAGES = "messages"
    RESPONSES = "responses"


class MuseModelLimits(BaseModel):
    context: int
    output: int


class MuseModelMetadata(BaseModel):
    """Muse's native model visibility and capability metadata."""

    name: str
    is_hidden: Literal[False] = False
    reasoning: bool | None = None
    limit: MuseModelLimits


class MuseMetadataEnvelope(BaseModel):
    muse_code: MuseModelMetadata = Field(serialization_alias="muse-code")


class ModelResponse(BaseModel):
    object: Literal["model"] = "model"
    created: int = 0
    owned_by: str = "uni-claude"
    created_at: str
    display_name: str
    id: str
    type: Literal["model"] = "model"
    provider_model_ref: str | None = None
    api_backend: Literal["responses"] | None = Field(
        default=None, serialization_alias="apiBackend"
    )
    max_retries: Literal[0] | None = Field(
        default=None, serialization_alias="maxRetries"
    )
    supports_reasoning_effort: bool | None = Field(
        default=None, serialization_alias="supportsReasoningEffort"
    )
    supports_reasoning: bool | None = Field(
        default=None, serialization_alias="supportsReasoning"
    )
    input_modalities: tuple[ModelInputModality, ...] | None = Field(
        default=None, serialization_alias="inputModalities"
    )
    context_window_tokens: int | None = Field(
        default=None, serialization_alias="contextWindow"
    )
    context_window_source: Literal["provider", "default"] | None = Field(
        default=None, serialization_alias="contextWindowSource"
    )
    max_output_tokens: int | None = Field(
        default=None, serialization_alias="maxCompletionTokens"
    )
    reasoning_efforts: tuple[str, ...] | None = Field(
        default=None, serialization_alias="reasoningEfforts"
    )
    inference_idle_timeout_seconds: int | None = Field(
        default=None, serialization_alias="inferenceIdleTimeoutSecs"
    )
    metadata: MuseMetadataEnvelope | None = None


class ModelsListResponse(BaseModel):
    object: Literal["list"] = "list"
    data: list[ModelResponse]
    first_id: str | None
    has_more: bool
    last_id: str | None
    default_model_id: str | None = None


SUPPORTED_CLAUDE_MODELS = [
    ModelResponse(
        id="claude-fable-5-2",
        display_name="Claude Fable 5.2",
        created_at=DISCOVERED_MODEL_CREATED_AT,
    ),
    ModelResponse(
        id="claude-opus-5-5",
        display_name="Claude Opus 5.5",
        created_at=DISCOVERED_MODEL_CREATED_AT,
    ),
    ModelResponse(
        id="claude-sonnet-5-5",
        display_name="Claude Sonnet 5.5",
        created_at=DISCOVERED_MODEL_CREATED_AT,
    ),
    ModelResponse(
        id="claude-haiku-5-5",
        display_name="Claude Haiku 5.5",
        created_at=DISCOVERED_MODEL_CREATED_AT,
    ),
]


def build_models_list_response(
    settings: Settings,
    runtime: ModelCatalogPort,
    *,
    view: ModelCatalogView = ModelCatalogView.CLAUDE,
) -> ModelsListResponse:
    """Return the application model inventory in the requested client view."""
    catalog = read_model_catalog(runtime, settings)
    if view in {ModelCatalogView.CLAUDE, ModelCatalogView.CLAUDE_DESKTOP}:
        return _build_claude_models_response(
            catalog,
            settings=settings,
            desktop=view is ModelCatalogView.CLAUDE_DESKTOP,
        )
    return _build_direct_models_response(catalog, view=view)


def build_muse_models_list_response(
    settings: Settings, runtime: ModelCatalogPort
) -> ModelsListResponse:
    """Keep routable IDs while making them visible to Muse's native picker."""
    catalog = build_models_list_response(
        settings, runtime, view=ModelCatalogView.RESPONSES
    )
    for model in catalog.data:
        context = model.context_window_tokens
        assert context is not None  # The Responses view resolves client context.
        # Muse discards all native metadata if either limit is missing.
        output = model.max_output_tokens
        if output is None:
            output = min(ANTHROPIC_DEFAULT_MAX_OUTPUT_TOKENS, context)
        model.metadata = MuseMetadataEnvelope(
            muse_code=MuseModelMetadata(
                name=model.display_name,
                reasoning=model.supports_reasoning,
                limit=MuseModelLimits(context=context, output=output),
            )
        )
    return catalog


def _disabled_providers() -> set[str]:
    try:
        from uni_claude.config.paths import ecosystem_state_path
        from uni_claude.core.ecosystem_state import EcosystemStateStore

        return set(
            EcosystemStateStore(ecosystem_state_path()).read().disabled_providers
        )
    except OSError, ValueError:
        return set()


def _is_model_live(ref: str, *, disabled: set[str]) -> bool:
    pid, _, mid = ref.partition("/")
    if not pid or not mid or pid in disabled:
        return False
    tracker = global_key_health_tracker()
    if tracker.is_paid_blocked(pid):
        return False
    clean_mid = mid.removeprefix("models/")
    return not (
        tracker.is_model_unavailable(pid, mid)
        or tracker.is_model_unavailable(pid, clean_mid)
    )


def _provider_has_healthy_key(
    settings: Settings, provider_id: str, *, disabled: set[str] | None = None
) -> bool:
    blocked = _disabled_providers() if disabled is None else disabled
    if provider_id in blocked:
        return False
    tracker = global_key_health_tracker()
    if tracker.is_paid_blocked(provider_id):
        return False
    custom = settings.custom_provider(provider_id)
    if custom is not None:
        count = max(1, len(custom.api_keys))
    else:
        descriptor = PROVIDER_CATALOG.get(provider_id)
        pcfg = settings.providers.get(provider_id)
        if pcfg is None:
            return False
        count = len(pcfg.api_keys)
        if count == 0:
            if descriptor is not None and descriptor.credential_env is not None:
                return False
            # Local or OAuth providers without api_keys remain eligible unless quarantined.
            return tracker.headroom_ratio(provider_id, 1) > 0.0
    return any(
        tracker.headroom_ratio(provider_id, k) > 0.0 for k in range(1, count + 1)
    )


def _is_coding_candidate(ref: str, *, explicitly_configured: set[str]) -> bool:
    if ref in explicitly_configured:
        return True
    low = ref.lower()
    return not any(tok in low for tok in _NON_CODING_MODEL_TOKENS)


def _select_top_claude_models(
    catalog: ModelCatalog,
    settings: Settings,
    *,
    limit: int,
) -> list[tuple[bool, str, str]]:
    """Pick up to `limit` working flagship models balanced across healthy providers."""
    explicit_refs_ordered = [
        ref.model_ref for ref in configured_chat_model_refs(settings)
    ]
    explicit_set = set(explicit_refs_ordered)
    by_ref = {m.provider_model_ref: m for m in catalog.models}
    disabled = _disabled_providers()

    chosen: list[tuple[bool, str, str]] = []
    seen_refs: set[str] = set()
    seen_normalized: set[tuple[str, str]] = set()

    def _norm_key(m_ref: str) -> tuple[str, str]:
        p_id, _, m_id = m_ref.partition("/")
        return (p_id.lower(), m_id.removeprefix("models/").lower())

    def add_model(m_ref: str, *, allow_dup_norm: bool = False) -> bool:
        norm = _norm_key(m_ref)
        if (
            len(chosen) >= limit
            or m_ref in seen_refs
            or (not allow_dup_norm and norm in seen_normalized)
            or m_ref not in by_ref
        ):
            return False
        m = by_ref[m_ref]
        native = supports_native_messages(m_ref.partition("/")[0])
        is_no_thinking = (not native) and (m.supports_reasoning is False)
        disp = m_ref if native else m.display_name
        chosen.append((is_no_thinking, m_ref, disp))
        seen_refs.add(m_ref)
        seen_normalized.add(norm)
        return True

    # 1) Include configured active/tier/fallback models ONLY when live, enabled, and healthy.
    for ref in explicit_refs_ordered:
        pid = ref.partition("/")[0]
        if not _is_model_live(ref, disabled=disabled):
            continue
        if not _provider_has_healthy_key(settings, pid, disabled=disabled):
            continue
        add_model(ref, allow_dup_norm=False)
        if len(chosen) >= limit:
            return chosen

    # 2) Rank healthy live coding models per provider so one verbose catalog never crowds out others.
    per_provider: dict[str, list[tuple[float, str]]] = {}
    for m in catalog.models:
        ref = m.provider_model_ref
        if ref in seen_refs:
            continue
        pid, _, mid = ref.partition("/")
        if mid.startswith("models/"):
            continue
        if not _is_model_live(ref, disabled=disabled):
            continue
        if not _provider_has_healthy_key(settings, pid, disabled=disabled):
            continue
        if not _is_coding_candidate(ref, explicitly_configured=explicit_set):
            continue
        score = model_quality_score(
            pid,
            mid,
            context_window_tokens=m.context_window_tokens,
            supports_thinking=m.supports_reasoning,
        )
        per_provider.setdefault(pid, []).append((score, ref))

    provider_queues: list[list[tuple[float, str]]] = []
    for rows in per_provider.values():
        rows.sort(key=lambda item: (-item[0], item[1].lower()))
        provider_queues.append(rows)
    provider_queues.sort(key=lambda rows: -rows[0][0])

    # Round-robin across providers, selecting each provider's highest-ranked live models first.
    depth = 0
    while len(chosen) < limit:
        added_any = False
        for rows in provider_queues:
            if depth < len(rows):
                add_model(rows[depth][1])
                added_any = True
                if len(chosen) >= limit:
                    break
        if not added_any:
            break
        depth += 1

    # Fallback: if every key is momentarily cooling, still advertise enabled configured models.
    if not chosen:
        for ref in explicit_refs_ordered:
            pid = ref.partition("/")[0]
            if pid not in disabled:
                add_model(ref, allow_dup_norm=False)
                if len(chosen) >= limit:
                    break

    return chosen


def _build_claude_models_response(
    catalog: ModelCatalog,
    *,
    settings: Settings | None = None,
    desktop: bool = False,
) -> ModelsListResponse:
    """Keep 4 shortcuts first and cap total advertised Claude picker models cleanly at 15."""
    models = list(SUPPORTED_CLAUDE_MODELS)
    remaining_slots = max(0, _CLAUDE_PICKER_MAX_MODELS - len(models))

    if settings is not None and len(catalog.models) > _SMALL_CATALOG_PRESERVE_THRESHOLD:
        for is_no_thinking, ref, disp in _select_top_claude_models(
            catalog, settings, limit=remaining_slots
        ):
            model_id = (
                desktop_model_id(ref, no_thinking=is_no_thinking)
                if desktop
                else (
                    no_thinking_gateway_model_id(ref)
                    if is_no_thinking
                    else gateway_model_id(ref)
                )
            )
            models.append(_discovered_model_response(model_id, display_name=disp))
    else:
        disabled = _disabled_providers()
        for model in catalog.models:
            if len(models) >= _CLAUDE_PICKER_MAX_MODELS:
                break
            ref = model.provider_model_ref
            if not _is_model_live(ref, disabled=disabled):
                continue
            native = supports_native_messages(ref.partition("/")[0])
            if native or model.supports_reasoning is not False:
                models.append(
                    _discovered_model_response(
                        desktop_model_id(ref) if desktop else gateway_model_id(ref),
                        display_name=ref if native else model.display_name,
                    )
                )
            if native or len(models) >= _CLAUDE_PICKER_MAX_MODELS:
                continue
            models.append(
                _discovered_model_response(
                    desktop_model_id(ref, no_thinking=True)
                    if desktop
                    else no_thinking_gateway_model_id(ref),
                    display_name=(
                        f"{model.display_name.removesuffix(' (no thinking)')} (no thinking)"
                    ),
                )
            )
    return ModelsListResponse(
        data=models[:_CLAUDE_PICKER_MAX_MODELS],
        first_id=models[0].id if models else None,
        has_more=False,
        last_id=models[-1].id if models else None,
    )


def _build_direct_models_response(
    catalog: ModelCatalog,
    *,
    view: ModelCatalogView,
) -> ModelsListResponse:
    models: list[ModelResponse] = []
    timeout_seconds = (
        _INFERENCE_IDLE_TIMEOUT_SECONDS if view is ModelCatalogView.RESPONSES else None
    )

    default_model_id = catalog.default_model_id
    disabled = _disabled_providers()
    for model in catalog.models:
        if not _is_model_live(model.provider_model_ref, disabled=disabled):
            continue
        native = view is ModelCatalogView.MESSAGES and supports_native_messages(
            model.provider_model_ref.partition("/")[0]
        )
        model_id = model.provider_model_ref if native else model.wire_slug
        if model.wire_slug == catalog.default_model_id:
            default_model_id = model_id
        allows_reasoning = model.supports_reasoning is not False
        models.append(
            ModelResponse(
                id=model_id,
                display_name=model.provider_model_ref if native else model.display_name,
                created_at=DISCOVERED_MODEL_CREATED_AT,
                provider_model_ref=model.provider_model_ref,
                api_backend=(
                    "responses" if view is ModelCatalogView.RESPONSES else None
                ),
                max_retries=0 if view is ModelCatalogView.RESPONSES else None,
                supports_reasoning=model.supports_reasoning,
                input_modalities=_serialize_input_modalities(model.input_modalities),
                context_window_tokens=context_window_for_client(model),
                context_window_source="provider"
                if model.context_window_tokens is not None
                and model.context_window_tokens > 0
                else "default",
                max_output_tokens=model.max_output_tokens,
                supports_reasoning_effort=(
                    allows_reasoning if view is ModelCatalogView.RESPONSES else None
                ),
                reasoning_efforts=(
                    _REASONING_EFFORTS
                    if view is ModelCatalogView.RESPONSES and allows_reasoning
                    else None
                ),
                inference_idle_timeout_seconds=timeout_seconds,
            )
        )

    return ModelsListResponse(
        data=models,
        default_model_id=default_model_id,
        first_id=models[0].id if models else None,
        has_more=False,
        last_id=models[-1].id if models else None,
    )


def _serialize_input_modalities(
    modalities: frozenset[ModelInputModality] | None,
) -> tuple[ModelInputModality, ...] | None:
    if modalities is None:
        return None
    return tuple(modality for modality in ModelInputModality if modality in modalities)


def _discovered_model_response(model_id: str, *, display_name: str) -> ModelResponse:
    return ModelResponse(
        id=model_id,
        display_name=display_name,
        created_at=DISCOVERED_MODEL_CREATED_AT,
    )

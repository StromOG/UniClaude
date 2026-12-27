"""Model routing for Claude-compatible requests."""

from collections.abc import Iterable
from dataclasses import dataclass, replace

from loguru import logger

from uni_claude.application.errors import (
    InvalidRequestError,
    UnknownProviderError,
)
from uni_claude.application.model_metadata import ProviderModelInfo
from uni_claude.application.ports import ModelInfoLookup
from uni_claude.config.model_refs import (
    is_retired_model_ref,
    parse_model_name,
    parse_provider_type,
    replace_retired_model_ref,
)
from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.config.reasoning import ReasoningPreference
from uni_claude.config.settings import Settings
from uni_claude.core.anthropic import (
    MessagesRequest,
    NativeTokenCountRequest,
    TokenCountRequest,
)
from uni_claude.core.anthropic.passthrough import NativeMessagesRequest
from uni_claude.core.chat_completions.request import ChatRequest
from uni_claude.core.gateway_model_ids import (
    DESKTOP_MODEL_PREFIX,
    DESKTOP_NO_THINKING_PREFIX,
    decode_gateway_model_id,
)
from uni_claude.core.gemini import GeminiRequest
from uni_claude.core.openai_responses import OpenAIResponsesRequest
from uni_claude.core.reasoning import ReasoningPolicy
from uni_claude.core.smart_routing import (
    KeyHealthTracker,
    SmartRoutingStrategy,
    global_key_health_tracker,
    model_quality_score,
)
from uni_claude.core.trace import trace_event

from .reasoning import (
    resolve_chat_reasoning_policy,
    resolve_gemini_reasoning_policy,
    resolve_reasoning_policy,
    resolve_responses_reasoning_policy,
)

_ROUTE_SETTINGS = (
    ("fable", "model_fable", "reasoning_fable"),
    ("opus", "model_opus", "reasoning_opus"),
    ("haiku", "model_haiku", "reasoning_haiku"),
    ("sonnet", "model_sonnet", "reasoning_sonnet"),
)

_NON_CODING_MODEL_TOKENS = (
    "embed",
    "rerank",
    "whisper",
    "tts",
    "imagen",
    "lyria",
    "veo",
    "flux",
    "dall-e",
    "sora",
    "moderation",
    "guard",
    "bge-",
    "ocr",
    "speech",
    "audio-preview",
    "realtime",
    "transcribe",
)


def _is_non_coding_model(model_id: str) -> bool:
    lowered = model_id.lower()
    return any(token in lowered for token in _NON_CODING_MODEL_TOKENS)


_RECOMMENDED_PROVIDER_MODELS: dict[str, str] = {
    "anthropic": "claude-sonnet-4-5",
    "openai_api": "gpt-4.1",
    "gemini": "gemini-3-flash-preview",
    "open_router": "meta-llama/llama-3.3-70b-instruct:free",
    "nvidia_nim": "nvidia/nemotron-3.5-lightning-30b-a3b",
    "groq": "openai/gpt-oss-120b",
    "deepseek": "deepseek-chat",
    "mistral": "mistral-large-latest",
    "codestral": "codestral-latest",
    "cerebras": "llama-3.3-70b",
    "sambanova": "Meta-Llama-3.3-70B-Instruct",
    "xai": "grok-3",
    "kimi": "kimi-k2-0711-preview",
    "kimi_code": "kimi-for-coding",
    "fireworks": "accounts/fireworks/models/deepseek-v3",
    "together": "deepseek-ai/DeepSeek-V3",
    "deepinfra": "deepseek-ai/DeepSeek-V3",
    "huggingface": "Qwen/Qwen2.5-Coder-32B-Instruct",
    "github_models": "gpt-4.1",
    "vercel_ai_gateway": "anthropic/claude-sonnet-4",
    "zai_api": "glm-4.5",
    "zai_coding": "glm-4.5",
    "perplexity": "sonar-pro",
    "baseten": "deepseek-ai/DeepSeek-V3-0324",
    "hyperbolic": "deepseek-ai/DeepSeek-V3",
    "upstage": "solar-pro2",
    "stepfun": "step-2-16k",
    "ai21": "jamba-large-1.7",
}


@dataclass(frozen=True, slots=True)
class ProviderModelTarget:
    """One canonical provider/model execution target."""

    provider_id: str
    provider_model: str
    provider_model_ref: str
    api_key_number: int = 1


@dataclass(frozen=True, slots=True)
class ProviderModelCandidate:
    """One execution target with a candidate-local reasoning preference."""

    target: ProviderModelTarget
    reasoning_preference: ReasoningPreference = ReasoningPreference.INHERIT


@dataclass(frozen=True, slots=True)
class ResolvedModelRoute:
    """One public model resolved to a primary and ordered fallbacks."""

    original_model: str
    primary: ProviderModelTarget
    fallbacks: tuple[ProviderModelCandidate, ...]
    reasoning_preference: ReasoningPreference


@dataclass(frozen=True, slots=True)
class RoutedMessagesRequest:
    request: MessagesRequest
    resolved: ResolvedModelRoute
    reasoning: ReasoningPolicy


@dataclass(frozen=True, slots=True)
class RoutedNativeMessagesRequest:
    request: NativeMessagesRequest
    resolved: ResolvedModelRoute


def supports_native_messages(provider_id: str) -> bool:
    descriptor = PROVIDER_CATALOG.get(provider_id)
    return descriptor is not None and descriptor.native_messages_passthrough


@dataclass(frozen=True, slots=True)
class RoutedResponsesRequest:
    request: OpenAIResponsesRequest
    resolved: ResolvedModelRoute
    reasoning: ReasoningPolicy


@dataclass(frozen=True, slots=True)
class RoutedGeminiRequest:
    request: GeminiRequest
    resolved: ResolvedModelRoute
    reasoning: ReasoningPolicy


@dataclass(frozen=True, slots=True)
class RoutedChatRequest:
    request: ChatRequest
    resolved: ResolvedModelRoute
    reasoning: ReasoningPolicy


@dataclass(frozen=True, slots=True)
class RoutedTokenCountRequest:
    request: TokenCountRequest | NativeTokenCountRequest
    resolved: ResolvedModelRoute


class ModelRouter:
    """Resolve incoming Claude model names to configured provider/model pairs."""

    def __init__(
        self,
        settings: Settings,
        *,
        health_tracker: KeyHealthTracker | None = None,
        catalog_infos: Iterable[ProviderModelInfo] = (),
        model_info_lookup: ModelInfoLookup | None = None,
    ) -> None:
        self._settings = settings
        self._health_tracker = health_tracker or global_key_health_tracker()
        self._model_info_lookup = model_info_lookup
        self._catalog_by_provider: dict[str, list[ProviderModelInfo]] = {}
        for info in catalog_infos:
            provider_id, sep, _model_name = info.model_id.partition("/")
            if sep and provider_id:
                self._catalog_by_provider.setdefault(provider_id, []).append(info)

    def resolve(self, claude_model_name: str) -> ResolvedModelRoute:
        (
            direct_provider_id,
            direct_provider_model,
            force_reasoning_off,
        ) = self._direct_provider_model(claude_model_name)
        if direct_provider_id is not None and direct_provider_model is not None:
            reasoning_preference = (
                ReasoningPreference.OFF
                if force_reasoning_off
                else self._settings.reasoning_policy
            )
            logger.debug(
                "MODEL DIRECT: '{}' -> provider='{}' model='{}' reasoning={}",
                claude_model_name,
                direct_provider_id,
                direct_provider_model,
                reasoning_preference.value,
            )
            primary = self._target(direct_provider_id, direct_provider_model)
            return self._build_resolved_route(
                original_model=claude_model_name,
                base_primary=primary,
                reasoning_preference=reasoning_preference,
            )

        provider_model_ref = self._resolve_model_ref(claude_model_name)
        reasoning_preference = self._resolve_reasoning_preference(claude_model_name)
        primary = self._target_from_ref(provider_model_ref)
        if primary.provider_model != claude_model_name:
            logger.debug(
                "MODEL MAPPING: '{}' -> '{}'",
                claude_model_name,
                primary.provider_model,
            )
        return self._build_resolved_route(
            original_model=claude_model_name,
            base_primary=primary,
            reasoning_preference=reasoning_preference,
        )

    def _build_resolved_route(
        self,
        *,
        original_model: str,
        base_primary: ProviderModelTarget,
        reasoning_preference: ReasoningPreference,
    ) -> ResolvedModelRoute:
        entries: list[tuple[ProviderModelCandidate, bool, bool]] = []
        seen: set[tuple[str, str, int]] = set()
        disabled_providers: set[str] = set()
        try:
            from uni_claude.config.paths import ecosystem_state_path
            from uni_claude.core.ecosystem_state import EcosystemStateStore

            disabled_providers = set(
                EcosystemStateStore(ecosystem_state_path()).read().disabled_providers
            )
        except OSError, ValueError:
            disabled_providers = set()

        def append_entry(
            candidate: ProviderModelCandidate,
            *,
            is_primary: bool,
            is_explicit: bool,
        ) -> None:
            if (
                not is_primary
                and candidate.target.provider_id in disabled_providers
            ):
                return
            key = (
                candidate.target.provider_id,
                candidate.target.provider_model,
                candidate.target.api_key_number,
            )
            if key in seen:
                return
            seen.add(key)
            entries.append((candidate, is_primary, is_explicit))

        append_entry(
            ProviderModelCandidate(base_primary, ReasoningPreference.INHERIT),
            is_primary=True,
            is_explicit=True,
        )
        for fallback in self._fallback_targets(base_primary):
            append_entry(fallback, is_primary=False, is_explicit=True)

        explicit_count = len(entries)
        strategy = self._settings.smart_routing_strategy
        if strategy is not SmartRoutingStrategy.MANUAL:
            if self._settings.smart_auto_key_rotation:
                snapshot = list(entries)
                for candidate, is_prim, _ in snapshot:
                    provider_cfg = self._settings.providers.get(
                        candidate.target.provider_id
                    )
                    if provider_cfg is None or len(provider_cfg.api_keys) <= 1:
                        continue
                    for key_num in range(1, len(provider_cfg.api_keys) + 1):
                        extra_target = self._target(
                            candidate.target.provider_id,
                            candidate.target.provider_model,
                            key_num,
                        )
                        append_entry(
                            ProviderModelCandidate(
                                extra_target, candidate.reasoning_preference
                            ),
                            is_primary=is_prim,
                            is_explicit=True,
                        )
            if self._settings.smart_cross_provider_failover:
                for provider_id, cfg in self._settings.providers.items():
                    if provider_id == base_primary.provider_id or not cfg.api_keys:
                        continue
                    for model_name in self._failover_models_for_provider(provider_id):
                        for key_num in range(1, len(cfg.api_keys) + 1):
                            cross_target = self._target(
                                provider_id, model_name, key_num
                            )
                            append_entry(
                                ProviderModelCandidate(
                                    cross_target, ReasoningPreference.INHERIT
                                ),
                                is_primary=False,
                                is_explicit=False,
                            )
                for custom_cfg in self._settings.custom_providers:
                    if (
                        custom_cfg.provider_id == base_primary.provider_id
                        or not custom_cfg.api_keys
                    ):
                        continue
                    for model_name in self._failover_models_for_provider(
                        custom_cfg.provider_id, custom_models=custom_cfg.model_ids
                    ):
                        for key_num in range(1, len(custom_cfg.api_keys) + 1):
                            cross_target = self._target(
                                custom_cfg.provider_id, model_name, key_num
                            )
                            append_entry(
                                ProviderModelCandidate(
                                    cross_target, ReasoningPreference.INHERIT
                                ),
                                is_primary=False,
                                is_explicit=False,
                            )

        if disabled_providers:
            enabled_entries = [
                e for e in entries if e[0].target.provider_id not in disabled_providers
            ]
            if enabled_entries:
                entries = enabled_entries
        scored_entries = [
            (
                index,
                self._score_candidate_entry(
                    index=index,
                    entry=entries[index],
                    strategy=strategy,
                ),
            )
            for index in range(len(entries))
        ]
        if strategy is not SmartRoutingStrategy.MANUAL:
            healthy_entries = [item for item in scored_entries if item[1][0] > 0]
            if healthy_entries:
                scored_entries = healthy_entries
        scored_entries.sort(key=lambda item: item[1], reverse=True)
        max_candidates = max(explicit_count, self._settings.smart_max_failover_hops)
        selected = [entries[idx][0] for idx, _ in scored_entries[:max_candidates]]
        return ResolvedModelRoute(
            original_model=original_model,
            primary=selected[0].target,
            fallbacks=tuple(selected[1:]),
            reasoning_preference=reasoning_preference,
        )

    def _score_candidate_entry(
        self,
        *,
        index: int,
        entry: tuple[ProviderModelCandidate, bool, bool],
        strategy: SmartRoutingStrategy,
    ) -> tuple[int, float, int]:
        candidate, is_primary, is_explicit = entry
        target = candidate.target
        info = (
            self._model_info_lookup(target.provider_id, target.provider_model)
            if self._model_info_lookup is not None
            else None
        )
        return self._health_tracker.candidate_sort_key(
            provider_id=target.provider_id,
            api_key_number=target.api_key_number,
            model_id=target.provider_model,
            original_index=index,
            strategy=strategy,
            is_primary_model=is_primary,
            is_explicit=is_explicit,
            preemptive_headroom_pct=self._settings.smart_preemptive_headroom_pct,
            context_window_tokens=info.context_window_tokens if info else None,
            supports_thinking=info.supports_thinking if info else None,
        )

    def _failover_models_for_provider(
        self, provider_id: str, *, custom_models: tuple[str, ...] = ()
    ) -> tuple[str, ...]:
        primary = self._best_model_for_provider(
            provider_id, custom_models=custom_models
        )
        if primary is None:
            return ()
        if provider_id == "open_router" and not primary.lower().endswith(":free"):
            discovered = self._catalog_by_provider.get(provider_id) or ()
            free_candidates = [
                info
                for info in discovered
                if info.model_id.lower().endswith(":free")
                and not _is_non_coding_model(info.model_id)
                and not self._health_tracker.is_model_unavailable(
                    provider_id,
                    info.model_id.partition("/")[2] or info.model_id,
                )
            ]
            if free_candidates:
                best_free = max(
                    free_candidates,
                    key=lambda info: model_quality_score(
                        provider_id,
                        info.model_id.partition("/")[2] or info.model_id,
                        context_window_tokens=info.context_window_tokens,
                        supports_thinking=info.supports_thinking,
                    ),
                )
                _, sep, bare_free = best_free.model_id.partition("/")
                free_name = bare_free if sep else best_free.model_id
                if free_name != primary:
                    return (primary, free_name)
        return (primary,)

    def _best_model_for_provider(
        self, provider_id: str, *, custom_models: tuple[str, ...] = ()
    ) -> str | None:
        discovered = self._catalog_by_provider.get(provider_id)
        paid_blocked = self._health_tracker.is_paid_blocked(provider_id)
        if discovered:
            coding = [
                info for info in discovered if not _is_non_coding_model(info.model_id)
            ] or list(discovered)
            eligible = [
                info
                for info in coding
                if not self._health_tracker.is_model_unavailable(
                    provider_id, info.model_id.partition("/")[2] or info.model_id
                )
                and (
                    not paid_blocked
                    or (info.model_id.partition("/")[2] or info.model_id)
                    .lower()
                    .endswith(":free")
                )
            ]
            pool = eligible or coding
            best_info = max(
                pool,
                key=lambda info: model_quality_score(
                    provider_id,
                    info.model_id.partition("/")[2] or info.model_id,
                    context_window_tokens=info.context_window_tokens,
                    supports_thinking=info.supports_thinking,
                ),
            )
            _, sep, bare = best_info.model_id.partition("/")
            return bare if sep else best_info.model_id
        if custom_models:
            return max(
                custom_models,
                key=lambda mid: model_quality_score(provider_id, mid),
            )
        return _RECOMMENDED_PROVIDER_MODELS.get(provider_id)

    def _target_from_ref(
        self, provider_model_ref: str, api_key_number: int = 1
    ) -> ProviderModelTarget:
        return self._target(
            parse_provider_type(provider_model_ref),
            parse_model_name(provider_model_ref),
            api_key_number,
        )

    def _target(
        self, provider_id: str, provider_model: str, api_key_number: int = 1
    ) -> ProviderModelTarget:
        self._validate_provider_id(provider_id)
        return ProviderModelTarget(
            provider_id=provider_id,
            provider_model=provider_model,
            provider_model_ref=f"{provider_id}/{provider_model}",
            api_key_number=api_key_number,
        )

    def _fallback_targets(
        self, primary: ProviderModelTarget
    ) -> tuple[ProviderModelCandidate, ...]:
        configured = tuple(
            ProviderModelCandidate(
                self._target_from_ref(entry.model, entry.api_key_number),
                entry.reasoning,
            )
            for entry in self._settings.model_fallbacks or ()
        )
        return tuple(
            candidate for candidate in configured if candidate.target != primary
        )

    def _validate_provider_id(self, provider_id: str) -> None:
        if provider_id not in self._settings.provider_ids:
            raise UnknownProviderError.for_provider(
                provider_id, self._settings.provider_ids
            )

    def _direct_provider_model(
        self, model_name: str
    ) -> tuple[str | None, str | None, bool]:
        try:
            decoded = decode_gateway_model_id(model_name)
        except ValueError:
            raise InvalidRequestError("Invalid Claude Desktop model ID") from None
        candidate = (
            f"{decoded.provider_id}/{decoded.provider_model}"
            if decoded is not None
            else model_name
        )
        if is_retired_model_ref(candidate):
            return (
                parse_provider_type(self._settings.model),
                parse_model_name(self._settings.model),
                decoded.force_reasoning_off if decoded is not None else False,
            )
        replacement = replace_retired_model_ref(candidate)
        if replacement != candidate:
            return (
                parse_provider_type(replacement),
                parse_model_name(replacement),
                decoded.force_reasoning_off if decoded is not None else False,
            )
        if decoded is not None:
            if decoded.provider_id not in self._settings.provider_ids:
                if decoded.provider_id.startswith("custom_") or model_name.partition(
                    "/"
                )[0] in {
                    DESKTOP_MODEL_PREFIX,
                    DESKTOP_NO_THINKING_PREFIX,
                }:
                    raise UnknownProviderError.for_provider(
                        decoded.provider_id, self._settings.provider_ids
                    )
                return None, None, False
            return (
                decoded.provider_id,
                decoded.provider_model,
                decoded.force_reasoning_off,
            )

        provider_id, separator, provider_model = model_name.partition("/")
        if not separator:
            return None, None, False
        if provider_id not in self._settings.provider_ids:
            if provider_id.startswith("custom_"):
                raise UnknownProviderError.for_provider(
                    provider_id, self._settings.provider_ids
                )
            return None, None, False
        if not provider_model:
            return None, None, False
        return provider_id, provider_model, False

    def _disabled_providers(self) -> set[str]:
        try:
            from uni_claude.config.paths import ecosystem_state_path
            from uni_claude.core.ecosystem_state import EcosystemStateStore

            return set(
                EcosystemStateStore(ecosystem_state_path()).read().disabled_providers
            )
        except OSError, ValueError:
            return set()

    def _provider_key_count(self, pid: str) -> int:
        provider_cfg = self._settings.providers.get(pid)
        if provider_cfg is not None:
            return len(provider_cfg.api_keys)
        for custom_cfg in self._settings.custom_providers:
            if custom_cfg.provider_id == pid:
                return len(custom_cfg.api_keys)
        return 0

    def _is_ref_healthy(
        self,
        model_ref: str,
        disabled: set[str],
        tracker: KeyHealthTracker,
    ) -> bool:
        pid = parse_provider_type(model_ref)
        model_id = parse_model_name(model_ref)
        if not pid or not model_id or pid in disabled:
            return False
        if pid not in self._settings.provider_ids:
            return False
        key_count = self._provider_key_count(pid)
        if key_count <= 0 and pid not in {"ollama", "lmstudio", "llamacpp"}:
            return False
        if tracker.is_paid_blocked(pid):
            return False
        if tracker.is_model_unavailable(pid, model_id):
            return False
        return any(
            tracker.headroom_ratio(pid, key_num) > 0.0
            for key_num in range(1, max(1, key_count) + 1)
        )

    def _dynamic_tier_map(self) -> dict[str, str]:
        """Dynamically assign Fable/Opus/Sonnet/Haiku to healthy available models."""
        disabled = self._disabled_providers()
        tracker = global_key_health_tracker()
        seen: set[str] = set()
        candidates: list[tuple[float, str, str]] = []

        raw_refs: list[str] = [
            candidate.strip()
            for candidate in (
                self._settings.model,
                self._settings.model_fable,
                self._settings.model_opus,
                self._settings.model_sonnet,
                self._settings.model_haiku,
                *(fb.model for fb in self._settings.model_fallbacks or ()),
            )
            if isinstance(candidate, str) and candidate.strip()
        ]
        raw_refs.extend(
            f"{pid}/{rec_model}"
            for pid, rec_model in _RECOMMENDED_PROVIDER_MODELS.items()
            if pid in self._settings.provider_ids
            and pid not in disabled
            and self._provider_key_count(pid) > 0
        )

        for ref in raw_refs:
            if ref in seen or ref.lower() == "auto":
                continue
            seen.add(ref)
            pid = parse_provider_type(ref)
            model_id = parse_model_name(ref)
            if not pid or not model_id or _is_non_coding_model(model_id):
                continue
            if not self._is_ref_healthy(ref, disabled, tracker):
                continue
            score = model_quality_score(pid, model_id)
            candidates.append((score, pid, ref))

        if not candidates:
            return {}

        # Sort smartest first; prefer distinct providers when filling top tiers.
        candidates.sort(key=lambda item: item[0], reverse=True)
        ranked_diverse: list[str] = []
        used_providers: set[str] = set()
        for _, pid, ref in candidates:
            if pid not in used_providers:
                used_providers.add(pid)
                ranked_diverse.append(ref)
        for _, _, ref in candidates:
            if ref not in ranked_diverse:
                ranked_diverse.append(ref)

        total = len(ranked_diverse)
        fable_ref = ranked_diverse[0]
        opus_ref = ranked_diverse[1] if total >= 2 else fable_ref
        sonnet_ref = ranked_diverse[2] if total >= 3 else opus_ref
        # Haiku picks the fastest healthy non-reasoning model (avoiding slow thinking models).
        def _haiku_speed_key(item: tuple[float, str, str]) -> tuple[int, float, float]:
            score, pid, ref = item
            model_lower = ref.lower()
            is_thinking = (
                "thinking" in model_lower
                or "reasoner" in model_lower
                or "r1" in model_lower
                or "nemotron" in model_lower
            )
            key_count = max(1, self._provider_key_count(pid))
            lats = [
                lat
                for kn in range(1, key_count + 1)
                if (lat := tracker.avg_latency_ms(pid, kn)) is not None
            ]
            measured_ms = min(lats) if lats else 900.0
            return (1 if is_thinking else 0, measured_ms, -score)

        haiku_ref = min(candidates, key=_haiku_speed_key)[2] if total >= 2 else sonnet_ref
        return {
            "fable": fable_ref,
            "opus": opus_ref,
            "sonnet": sonnet_ref,
            "haiku": haiku_ref,
        }

    def _resolve_model_ref(self, claude_model_name: str) -> str:
        """Resolve a Claude model name dynamically to the best healthy tier model."""

        route = self._matched_route(claude_model_name)
        if route is not None:
            tier_key, setting_name, _ = route
            configured: object = getattr(self._settings, setting_name)
            disabled = self._disabled_providers()
            tracker = global_key_health_tracker()
            if (
                isinstance(configured, str)
                and configured.strip()
                and configured.strip().lower() != "auto"
                and self._is_ref_healthy(configured.strip(), disabled, tracker)
            ):
                return configured.strip()
            tier_map = self._dynamic_tier_map()
            picked = tier_map.get(tier_key)
            if picked:
                return picked
            if isinstance(configured, str) and configured.strip():
                return configured.strip()
        return self._settings.model

    def _resolve_reasoning_preference(
        self, claude_model_name: str
    ) -> ReasoningPreference:
        """Resolve a route override without inspecting the provider model."""

        route = self._matched_route(claude_model_name)
        if route is not None:
            preference: ReasoningPreference = getattr(self._settings, route[2])
            if preference is not ReasoningPreference.INHERIT:
                return preference
        return self._settings.reasoning_policy

    @staticmethod
    def _matched_route(model_name: str) -> tuple[str, str, str] | None:
        normalized = model_name.lower()
        return next(
            (route for route in _ROUTE_SETTINGS if route[0] in normalized),
            None,
        )

    def route_native_messages(
        self,
        request: NativeMessagesRequest,
        resolved: ResolvedModelRoute,
    ) -> RoutedNativeMessagesRequest:
        eligible = tuple(
            candidate
            for candidate in resolved.fallbacks
            if supports_native_messages(candidate.target.provider_id)
        )
        trace_event(
            stage="routing",
            event="uni_claude.api.route.messages_contract",
            source="application",
            contract="native",
            excluded_fallbacks=tuple(
                candidate.target.provider_model_ref
                for candidate in resolved.fallbacks
                if candidate not in eligible
            ),
        )
        return RoutedNativeMessagesRequest(
            request, replace(resolved, fallbacks=eligible)
        )

    def resolve_messages_request(
        self, request: MessagesRequest
    ) -> RoutedMessagesRequest:
        """Return an internal routed request context."""
        resolved = self.resolve(request.model)
        routed = request.model_copy(deep=True)
        routed.model = resolved.primary.provider_model
        return RoutedMessagesRequest(
            request=routed,
            resolved=resolved,
            reasoning=resolve_reasoning_policy(
                routed,
                resolved.reasoning_preference,
            ),
        )

    def resolve_token_count_request(
        self,
        request: TokenCountRequest | NativeTokenCountRequest,
        *,
        resolved: ResolvedModelRoute | None = None,
    ) -> RoutedTokenCountRequest:
        """Return an internal token-count request context."""
        resolved = resolved or self.resolve(request.model)
        routed = request.model_copy(
            update={"model": resolved.primary.provider_model}, deep=True
        )
        return RoutedTokenCountRequest(request=routed, resolved=resolved)

    def resolve_responses_request(
        self,
        request: OpenAIResponsesRequest,
    ) -> RoutedResponsesRequest:
        """Route a Responses request without converting its protocol shape."""

        resolved = self.resolve(request.model)
        routed = request.model_copy(deep=True)
        routed.model = resolved.primary.provider_model
        return RoutedResponsesRequest(
            request=routed,
            resolved=resolved,
            reasoning=resolve_responses_reasoning_policy(
                routed,
                resolved.reasoning_preference,
            ),
        )

    def resolve_gemini_request(self, request: GeminiRequest) -> RoutedGeminiRequest:
        resolved = self.resolve(request.model)
        return RoutedGeminiRequest(
            request=request.model_copy(
                update={"model": resolved.primary.provider_model}, deep=True
            ),
            resolved=resolved,
            reasoning=resolve_gemini_reasoning_policy(
                request, resolved.reasoning_preference
            ),
        )

    def resolve_chat_request(self, request: ChatRequest) -> RoutedChatRequest:
        resolved = self.resolve(request.model)
        return RoutedChatRequest(
            request=request.model_copy(
                update={"model": resolved.primary.provider_model}, deep=True
            ),
            resolved=resolved,
            reasoning=resolve_chat_reasoning_policy(
                request, resolved.reasoning_preference
            ),
        )

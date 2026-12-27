"""Runtime key health tracking, quota headroom scoring, and smart failover ordering."""

import math
import threading
import time
from collections.abc import Mapping
from dataclasses import dataclass
from enum import StrEnum

from uni_claude.core.json_types import JsonObject, JsonValue

_FREE_OR_GENEROUS_PROVIDERS = frozenset(
    {
        "nvidia_nim",
        "groq",
        "open_router",
        "gemini",
        "cerebras",
        "sambanova",
        "mistral",
        "codestral",
        "huggingface",
        "github_models",
        "github_copilot",
        "ollama_cloud",
        "lmstudio",
        "ollama",
        "llamacpp",
    }
)

_HIGH_TIER_MODEL_TOKENS = (
    ("claude-opus-4", 98.0),
    ("claude-4", 96.0),
    ("claude-sonnet-4", 95.0),
    ("claude-3-7", 93.0),
    ("claude-3.7", 93.0),
    ("claude-3-5", 90.0),
    ("claude-3.5", 90.0),
    ("gpt-5", 96.0),
    ("o3-pro", 96.0),
    ("o3", 94.0),
    ("o4-mini", 90.0),
    ("gpt-4.1", 91.0),
    ("gpt-oss-120b", 89.0),
    ("gemini-3.1-pro", 95.0),
    ("gemini-3-flash", 88.0),
    ("gemini-3", 90.0),
    ("gemini-2.5-pro", 94.0),
    ("gemini-2.5-flash", 85.0),
    ("mistral-large", 93.0),
    ("kimi-k3", 92.0),
    ("deepseek-r1", 92.0),
    ("deepseek-v3", 90.0),
    ("deepseek-reasoner", 92.0),
    ("deepseek-chat", 88.0),
    ("nemotron-3-ultra", 89.0),
    ("qwen3-coder", 90.0),
    ("qwen3.8", 88.0),
    ("qwen-2.5-coder", 86.0),
    ("qwen3", 86.0),
    ("llama-4", 88.0),
    ("llama-3.3-70b", 84.0),
    ("gemma-4-31b", 84.0),
    ("grok-3", 91.0),
    ("codestral", 86.0),
    ("opus", 90.0),
    ("sonnet", 86.0),
    ("pro", 80.0),
)

_LIGHT_TIER_MODEL_TOKENS = (
    ("nano", -14.0),
    ("mini", -8.0),
    ("haiku", -6.0),
    ("flash", -4.0),
    ("8b", -12.0),
    ("7b", -12.0),
    ("3b", -18.0),
    ("1b", -22.0),
)


class SmartRoutingStrategy(StrEnum):
    """How Uni-Claude prioritizes healthy keys and fallback models."""

    BALANCED = "balanced"
    QUALITY_FIRST = "quality_first"
    HEADROOM_FIRST = "headroom_first"
    FREE_FIRST = "free_first"
    MANUAL = "manual"


@dataclass(frozen=True, slots=True)
class RateLimitObservation:
    """Rate-limit headroom extracted from upstream HTTP response headers."""

    remaining_requests: int | None = None
    limit_requests: int | None = None
    remaining_tokens: int | None = None
    limit_tokens: int | None = None
    retry_after_seconds: float | None = None


@dataclass(slots=True)
class KeyHealthRecord:
    """Mutable runtime telemetry for one provider API key."""

    provider_id: str
    api_key_number: int
    remaining_requests: int | None = None
    limit_requests: int | None = None
    remaining_tokens: int | None = None
    limit_tokens: int | None = None
    cooldown_until: float = 0.0
    auth_invalid: bool = False
    auth_quarantine_until: float = 0.0
    consecutive_failures: int = 0
    circuit_open_count: int = 0
    success_count: int = 0
    failure_count: int = 0
    rate_limit_hits: int = 0
    avg_latency_ms: float | None = None
    last_error: str | None = None
    last_model: str | None = None
    last_updated_at: float = 0.0


def _parse_optional_int(value: str | None) -> int | None:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    try:
        parsed = int(float(stripped))
    except ValueError:
        return None
    return parsed if parsed >= 0 else None


def _parse_optional_float(value: str | None) -> float | None:
    if value is None:
        return None
    stripped = value.strip()
    if not stripped:
        return None
    try:
        parsed = float(stripped)
    except ValueError:
        return None
    return parsed if math.isfinite(parsed) and parsed >= 0.0 else None


def parse_rate_limit_headers(headers: Mapping[str, str]) -> RateLimitObservation:
    """Extract normalized request/token quota remaining counts and retry-after."""
    lowered = {key.lower(): value for key, value in headers.items()}
    rem_req = _parse_optional_int(
        lowered.get("x-ratelimit-remaining-requests")
        or lowered.get("anthropic-ratelimit-requests-remaining")
        or lowered.get("x-ratelimit-remaining")
    )
    lim_req = _parse_optional_int(
        lowered.get("x-ratelimit-limit-requests")
        or lowered.get("anthropic-ratelimit-requests-limit")
        or lowered.get("x-ratelimit-limit")
    )
    rem_tok = _parse_optional_int(
        lowered.get("x-ratelimit-remaining-tokens")
        or lowered.get("anthropic-ratelimit-tokens-remaining")
    )
    lim_tok = _parse_optional_int(
        lowered.get("x-ratelimit-limit-tokens")
        or lowered.get("anthropic-ratelimit-tokens-limit")
    )
    retry_after = _parse_optional_float(lowered.get("retry-after"))
    return RateLimitObservation(
        remaining_requests=rem_req,
        limit_requests=lim_req,
        remaining_tokens=rem_tok,
        limit_tokens=lim_tok,
        retry_after_seconds=retry_after,
    )


def model_quality_score(
    provider_id: str,
    model_id: str,
    *,
    context_window_tokens: int | None = None,
    supports_thinking: bool | None = None,
) -> float:
    """Estimate model capability/quality on a normalized 0..100 scale."""
    normalized = model_id.strip().lower()
    score = 72.0
    for token, tier_score in _HIGH_TIER_MODEL_TOKENS:
        if token in normalized:
            score = max(score, tier_score)
            break
    for token, delta in _LIGHT_TIER_MODEL_TOKENS:
        if token in normalized:
            score += delta
            break
    if supports_thinking is True:
        score += 4.0
    if context_window_tokens is not None:
        if context_window_tokens >= 180_000:
            score += 4.0
        elif context_window_tokens >= 64_000:
            score += 2.0
    if provider_id in _FREE_OR_GENEROUS_PROVIDERS:
        score += 0.5
    return max(10.0, min(100.0, score))


class KeyHealthTracker:
    """Thread-safe key/provider telemetry tracker driving smart routing decisions."""

    def __init__(self, *, clock: object | None = None) -> None:
        self._lock = threading.RLock()
        self._records: dict[tuple[str, int], KeyHealthRecord] = {}
        self._unavailable_models: dict[tuple[str, str], float] = {}
        self._paid_blocked_until: dict[str, float] = {}
        self._custom_monotonic = clock if callable(clock) else None

    def _now(self) -> float:
        if self._custom_monotonic is not None:
            value: object = self._custom_monotonic()
            if isinstance(value, int | float):
                return float(value)
        return time.monotonic()

    def _get_or_create(self, provider_id: str, api_key_number: int) -> KeyHealthRecord:
        key = (provider_id, api_key_number)
        record = self._records.get(key)
        if record is None:
            record = KeyHealthRecord(
                provider_id=provider_id,
                api_key_number=api_key_number,
            )
            self._records[key] = record
        return record

    def clear(self) -> None:
        with self._lock:
            self._records.clear()
            self._unavailable_models.clear()
            self._paid_blocked_until.clear()

    def mark_model_unavailable(
        self, provider_id: str, model_id: str, *, cooldown_s: float = 1800.0
    ) -> None:
        with self._lock:
            self._unavailable_models[(provider_id, model_id)] = max(
                self._unavailable_models.get((provider_id, model_id), 0.0),
                self._now() + max(1.0, cooldown_s),
            )

    def is_model_unavailable(self, provider_id: str, model_id: str) -> bool:
        with self._lock:
            until = self._unavailable_models.get((provider_id, model_id))
            if until is None:
                return False
            if until > self._now():
                return True
            self._unavailable_models.pop((provider_id, model_id), None)
            return False

    def mark_paid_blocked(
        self, provider_id: str, *, cooldown_s: float = 1800.0
    ) -> None:
        with self._lock:
            self._paid_blocked_until[provider_id] = max(
                self._paid_blocked_until.get(provider_id, 0.0),
                self._now() + max(1.0, cooldown_s),
            )

    def is_paid_blocked(self, provider_id: str) -> bool:
        with self._lock:
            until = self._paid_blocked_until.get(provider_id)
            if until is None:
                return False
            if until > self._now():
                return True
            self._paid_blocked_until.pop(provider_id, None)
            return False

    def has_telemetry(self, provider_id: str, api_key_number: int) -> bool:
        with self._lock:
            return (provider_id, api_key_number) in self._records

    def avg_latency_ms(self, provider_id: str, api_key_number: int) -> float | None:
        """Return observed moving-average latency in milliseconds for one key."""
        with self._lock:
            rec = self._records.get((provider_id, api_key_number))
            if rec is None or rec.avg_latency_ms is None or rec.avg_latency_ms <= 0.0:
                return None
            return rec.avg_latency_ms

    def record_headers(
        self,
        provider_id: str,
        api_key_number: int,
        headers: Mapping[str, str],
        *,
        model_id: str | None = None,
    ) -> None:
        obs = parse_rate_limit_headers(headers)
        if (
            obs.remaining_requests is None
            and obs.limit_requests is None
            and obs.remaining_tokens is None
            and obs.limit_tokens is None
            and obs.retry_after_seconds is None
        ):
            return
        with self._lock:
            now = self._now()
            rec = self._get_or_create(provider_id, api_key_number)
            if obs.remaining_requests is not None:
                rec.remaining_requests = obs.remaining_requests
            if obs.limit_requests is not None:
                rec.limit_requests = obs.limit_requests
            if obs.remaining_tokens is not None:
                rec.remaining_tokens = obs.remaining_tokens
            if obs.limit_tokens is not None:
                rec.limit_tokens = obs.limit_tokens
            if obs.retry_after_seconds is not None and obs.retry_after_seconds > 0:
                rec.cooldown_until = max(
                    rec.cooldown_until, now + obs.retry_after_seconds
                )
            if model_id is not None:
                rec.last_model = model_id
            rec.last_updated_at = now

    def record_success(
        self,
        provider_id: str,
        api_key_number: int,
        *,
        model_id: str | None = None,
        latency_ms: float | None = None,
        headers: Mapping[str, str] | None = None,
    ) -> None:
        with self._lock:
            now = self._now()
            rec = self._get_or_create(provider_id, api_key_number)
            rec.auth_invalid = False
            rec.auth_quarantine_until = 0.0
            rec.cooldown_until = 0.0
            rec.consecutive_failures = 0
            rec.success_count += 1
            rec.last_error = None
            if model_id is not None:
                rec.last_model = model_id
            if (
                latency_ms is not None
                and math.isfinite(latency_ms)
                and latency_ms >= 0.0
            ):
                rec.avg_latency_ms = (
                    latency_ms
                    if rec.avg_latency_ms is None
                    else (0.7 * rec.avg_latency_ms + 0.3 * latency_ms)
                )
            rec.last_updated_at = now
        if headers is not None:
            self.record_headers(provider_id, api_key_number, headers, model_id=model_id)

    def record_failure(
        self,
        provider_id: str,
        api_key_number: int,
        *,
        model_id: str | None = None,
        is_rate_limit: bool = False,
        is_auth_error: bool = False,
        retry_after_s: float | None = None,
        default_cooldown_s: float = 45.0,
        circuit_threshold: int = 3,
        safe_auth_quarantine: bool = True,
        error_summary: str | None = None,
    ) -> None:
        with self._lock:
            now = self._now()
            rec = self._get_or_create(provider_id, api_key_number)
            rec.failure_count += 1
            rec.consecutive_failures += 1
            if model_id is not None:
                rec.last_model = model_id
            if error_summary is not None:
                rec.last_error = error_summary[:180]
            if is_auth_error and safe_auth_quarantine:
                rec.auth_invalid = True
                rec.auth_quarantine_until = max(
                    rec.auth_quarantine_until,
                    now + max(300.0, default_cooldown_s * 6.0),
                )
            if is_rate_limit:
                rec.rate_limit_hits += 1
                wait_s = (
                    retry_after_s
                    if retry_after_s is not None and retry_after_s > 0
                    else default_cooldown_s
                )
                rec.cooldown_until = max(rec.cooldown_until, now + wait_s)
            elif rec.consecutive_failures >= max(1, circuit_threshold):
                rec.circuit_open_count += 1
                multiplier = float(1 << min(rec.circuit_open_count - 1, 3))
                backoff = min(600.0, default_cooldown_s * multiplier)
                rec.cooldown_until = max(rec.cooldown_until, now + backoff)
            rec.last_updated_at = now

    def headroom_ratio(self, provider_id: str, api_key_number: int) -> float:
        """Return normalized remaining limit headroom in [0.0, 1.0]."""
        with self._lock:
            now = self._now()
            rec = self._records.get((provider_id, api_key_number))
            if rec is None:
                return 1.0
            if rec.auth_invalid and rec.auth_quarantine_until > now:
                return 0.0
            if rec.cooldown_until > now:
                return 0.0
            ratios: list[float] = []
            if (
                rec.remaining_requests is not None
                and rec.limit_requests is not None
                and rec.limit_requests > 0
            ):
                ratios.append(
                    max(0.0, min(1.0, rec.remaining_requests / rec.limit_requests))
                )
            if (
                rec.remaining_tokens is not None
                and rec.limit_tokens is not None
                and rec.limit_tokens > 0
            ):
                ratios.append(
                    max(0.0, min(1.0, rec.remaining_tokens / rec.limit_tokens))
                )
            if not ratios:
                return max(0.2, 1.0 - min(0.6, rec.consecutive_failures * 0.15))
            return min(ratios)

    def candidate_sort_key(
        self,
        *,
        provider_id: str,
        api_key_number: int,
        model_id: str,
        original_index: int,
        strategy: SmartRoutingStrategy,
        is_primary_model: bool = False,
        is_explicit: bool = False,
        preemptive_headroom_pct: int = 12,
        context_window_tokens: int | None = None,
        supports_thinking: bool | None = None,
    ) -> tuple[int, float, int]:
        """Return descending sort key `(health_tier, weighted_score, -original_index)`."""
        if strategy is SmartRoutingStrategy.MANUAL:
            return (3, 0.0, -original_index)

        with self._lock:
            now = self._now()
            unavailable_until = self._unavailable_models.get((provider_id, model_id))
            if unavailable_until is not None and unavailable_until > now:
                return (0, -999.0, -original_index)
            paid_until = self._paid_blocked_until.get(provider_id)
            if (
                paid_until is not None
                and paid_until > now
                and not model_id.strip().lower().endswith(":free")
            ):
                return (0, -998.0, -original_index)
            rec = self._records.get((provider_id, api_key_number))
            if rec is None:
                health_tier = 3
                headroom = 1.0
                latency_penalty = 0.0
                failure_penalty = 0.0
                cooldown_penalty = 0.0
            else:
                if rec.auth_invalid and rec.auth_quarantine_until > now:
                    health_tier = 0
                    cooldown_penalty = rec.auth_quarantine_until - now
                elif rec.cooldown_until > now:
                    health_tier = 0
                    cooldown_penalty = rec.cooldown_until - now
                else:
                    cooldown_penalty = 0.0
                    headroom = self.headroom_ratio(provider_id, api_key_number)
                    threshold = max(0.0, min(0.5, preemptive_headroom_pct / 100.0))
                    if headroom <= threshold:
                        health_tier = 1
                    elif rec.consecutive_failures > 0:
                        health_tier = 2
                    else:
                        health_tier = 3
                headroom = self.headroom_ratio(provider_id, api_key_number)
                latency_penalty = (
                    min(12.0, rec.avg_latency_ms / 1000.0)
                    if rec.avg_latency_ms is not None
                    else 0.0
                )
                failure_penalty = min(30.0, rec.consecutive_failures * 8.0)

        if (
            strategy is SmartRoutingStrategy.BALANCED
            and is_explicit
            and health_tier == 3
            and headroom >= 0.5
        ):
            return (3, 250.0 if is_primary_model else 200.0, -original_index)

        quality = model_quality_score(
            provider_id,
            model_id,
            context_window_tokens=context_window_tokens,
            supports_thinking=supports_thinking,
        )
        primary_bonus = 40.0 if is_primary_model else 0.0
        explicit_bonus = 60.0 if is_explicit else 0.0
        free_bonus = 18.0 if provider_id in _FREE_OR_GENEROUS_PROVIDERS else 0.0

        # Keep equal-health clean candidates in original order when telemetry is absent.
        if strategy is SmartRoutingStrategy.BALANCED:
            weighted = (
                explicit_bonus
                + (headroom * 45.0)
                + (quality * 0.35)
                + primary_bonus
                - latency_penalty
                - failure_penalty
                - (cooldown_penalty * 0.05)
            )
        elif strategy is SmartRoutingStrategy.QUALITY_FIRST:
            weighted = (
                quality
                + (headroom * 20.0)
                + (primary_bonus * 0.6)
                - latency_penalty
                - failure_penalty
                - (cooldown_penalty * 0.05)
            )
        elif strategy is SmartRoutingStrategy.HEADROOM_FIRST:
            weighted = (
                (headroom * 80.0)
                + (quality * 0.2)
                + (primary_bonus * 0.4)
                - latency_penalty
                - failure_penalty
                - (cooldown_penalty * 0.05)
            )
        else:  # SmartRoutingStrategy.FREE_FIRST
            weighted = (
                free_bonus
                + (headroom * 40.0)
                + (quality * 0.3)
                + (primary_bonus * 0.5)
                - latency_penalty
                - failure_penalty
                - (cooldown_penalty * 0.05)
            )

        return (health_tier, round(weighted, 4), -original_index)

    def snapshot(self) -> JsonObject:
        """Return safe diagnostic metrics for all tracked provider keys."""
        with self._lock:
            now = self._now()
            items: list[JsonValue] = []
            for (provider_id, key_num), rec in sorted(self._records.items()):
                cooldown_rem = max(0.0, rec.cooldown_until - now)
                quarantine_rem = (
                    max(0.0, rec.auth_quarantine_until - now)
                    if rec.auth_invalid
                    else 0.0
                )
                status = (
                    "auth_quarantined"
                    if quarantine_rem > 0
                    else "cooling"
                    if cooldown_rem > 0
                    else "degraded"
                    if rec.consecutive_failures > 0
                    else "healthy"
                )
                entry: JsonObject = {
                    "provider_id": provider_id,
                    "api_key_number": key_num,
                    "status": status,
                    "headroom_pct": round(
                        self.headroom_ratio(provider_id, key_num) * 100.0, 1
                    ),
                    "remaining_requests": rec.remaining_requests,
                    "limit_requests": rec.limit_requests,
                    "remaining_tokens": rec.remaining_tokens,
                    "limit_tokens": rec.limit_tokens,
                    "cooldown_remaining_s": round(max(cooldown_rem, quarantine_rem), 2),
                    "consecutive_failures": rec.consecutive_failures,
                    "circuit_open_count": rec.circuit_open_count,
                    "success_count": rec.success_count,
                    "failure_count": rec.failure_count,
                    "rate_limit_hits": rec.rate_limit_hits,
                    "avg_latency_ms": (
                        round(rec.avg_latency_ms, 1)
                        if rec.avg_latency_ms is not None
                        else None
                    ),
                    "last_model": rec.last_model,
                    "last_error": rec.last_error,
                }
                items.append(entry)
            return {
                "tracked_keys": len(items),
                "healthy_keys": sum(
                    1
                    for item in items
                    if isinstance(item, dict) and item.get("status") == "healthy"
                ),
                "cooling_keys": sum(
                    1
                    for item in items
                    if isinstance(item, dict)
                    and item.get("status") in {"cooling", "auth_quarantined"}
                ),
                "keys": items,
            }


_GLOBAL_KEY_HEALTH_TRACKER = KeyHealthTracker()


def global_key_health_tracker() -> KeyHealthTracker:
    """Return the process-wide key health tracker singleton."""
    return _GLOBAL_KEY_HEALTH_TRACKER

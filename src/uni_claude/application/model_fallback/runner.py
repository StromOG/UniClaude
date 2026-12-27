"""Execute ordered model candidates while preserving safe response continuity."""

import asyncio
import sys
import time
from collections.abc import AsyncGenerator, AsyncIterator, Callable, Mapping

from uni_claude.core.failures import ExecutionFailure, FailureKind
from uni_claude.core.request_outcomes import record_request_route
from uni_claude.core.smart_routing import (
    KeyHealthTracker,
    global_key_health_tracker,
    parse_rate_limit_headers,
)
from uni_claude.core.stream_delivery import StreamDeliveryState
from uni_claude.core.stream_output import StreamOutput
from uni_claude.core.stream_recovery import ContinuationSeed
from uni_claude.core.trace import close_stream_input

from ..routing import ProviderModelCandidate
from .decision import CandidateFailure, Fail, Fallback, Handoff, next_step
from .traces import trace_fallback_selected, trace_fallback_started
from .types import CandidateStreamOpener, WireApi


async def stream_model_candidates(
    candidates: tuple[ProviderModelCandidate, ...],
    open_candidate: CandidateStreamOpener,
    *,
    get_delivery: Callable[[], StreamDeliveryState | None],
    request_id: str,
    wire_api: WireApi,
    generation_id: int | None = None,
    health_tracker: KeyHealthTracker | None = None,
    default_cooldown_s: float = 45.0,
    circuit_threshold: int = 3,
    safe_auth_quarantine: bool = True,
) -> AsyncGenerator[StreamOutput]:
    """Run candidates sequentially, closing each before a safe model transition.

    Delivery is acquired on first iteration, after the response consumer binds it.
    The opener owns protocol-specific preparation; this iterator owns its streams.
    """
    tracker = health_tracker or global_key_health_tracker()
    delivery = get_delivery()
    if delivery is None:
        raise RuntimeError("Generation requires a response delivery context")
    continuation: ContinuationSeed | None = None
    blocked_keys: set[tuple[str, int]] = set()
    last_failure: ExecutionFailure | None = None
    for index, candidate in enumerate(candidates):
        target = candidate.target
        key_slot = (target.provider_id, target.api_key_number)
        has_later_other = any(
            (c.target.provider_id, c.target.api_key_number) not in blocked_keys
            and (c.target.provider_id, c.target.api_key_number) != key_slot
            for c in candidates[index + 1 :]
        )
        # Skip repeated models on a provider/key that already hit 429/402/auth failure
        # in this request so we never stall looping through 9 dead models on one provider.
        if (
            index > 0
            and last_failure is not None
            and key_slot in blocked_keys
        ):
            continue
        if (
            tracker.is_paid_blocked(target.provider_id)
            and has_later_other
        ):
            blocked_keys.add(key_slot)
            continue
        if index:
            # A replacement can fail before its provider opens an attempt.
            delivery.begin_attempt()
        record_request_route(
            target.provider_id,
            target.provider_model,
            api_key_number=target.api_key_number,
        )
        started_at = time.monotonic()
        provider_stream: AsyncIterator[StreamOutput] | None = None
        candidate_committed = False
        candidate_failure: ExecutionFailure | None = None
        try:
            try:
                provider_stream = await open_candidate(index, candidate, continuation)
            except ExecutionFailure as failure:
                candidate_failure = failure

            if provider_stream is None and candidate_failure is None:
                raise TypeError("provider stream method must return an async iterator")
            while provider_stream is not None:
                try:
                    chunk = await anext(provider_stream)
                except StopAsyncIteration:
                    break
                except ExecutionFailure as failure:
                    candidate_failure = failure
                    break
                if not any(chunk.frames) and not chunk.completed_calls:
                    await asyncio.sleep(0)
                    continue
                if not candidate_committed:
                    candidate_committed = True
                    if index > 0:
                        trace_fallback_selected(
                            request_id=request_id,
                            generation_id=generation_id,
                            wire_api=wire_api,
                            selected=target,
                            candidate_index=index + 1,
                            candidate_count=len(candidates),
                        )
                yield chunk
        finally:
            if provider_stream is not None:
                active_error = sys.exception()
                preserved_error = active_error or candidate_failure
                await close_stream_input(
                    provider_stream,
                    owner="model_fallback",
                    source="application",
                    preserved_error=preserved_error,
                )

        if candidate_failure is None:
            elapsed_ms = max(0.0, (time.monotonic() - started_at) * 1000.0)
            tracker.record_success(
                target.provider_id,
                target.api_key_number,
                model_id=target.provider_model,
                latency_ms=elapsed_ms,
            )
            return
        last_failure = candidate_failure
        if (
            candidate_failure.kind
            in {
                FailureKind.RATE_LIMIT,
                FailureKind.OVERLOADED,
                FailureKind.AUTHENTICATION,
                FailureKind.PERMISSION,
            }
            or candidate_failure.status_code == 402
        ):
            blocked_keys.add(key_slot)
        _record_candidate_failure_telemetry(
            tracker=tracker,
            provider_id=target.provider_id,
            api_key_number=target.api_key_number,
            model_id=target.provider_model,
            failure=candidate_failure,
            default_cooldown_s=default_cooldown_s,
            circuit_threshold=circuit_threshold,
            safe_auth_quarantine=safe_auth_quarantine,
        )
        next_candidate = next(
            (
                (i, c)
                for i, c in enumerate(candidates[index + 1 :], start=index + 1)
                if (c.target.provider_id, c.target.api_key_number) not in blocked_keys
            ),
            None,
        )
        step = next_step(
            CandidateFailure(
                context=candidate_failure.stream_context,
                retryable=candidate_failure.retryable,
                produced_output=candidate_committed,
            ),
            content_released=delivery.content_released,
            # Reading the prefix snapshots the delivered stream; only a
            # failure with stream evidence needs it.
            prefix=(
                delivery.prefix
                if candidate_failure.stream_context is not None
                else None
            ),
            seed=continuation,
            has_next=next_candidate is not None,
        )
        match step:
            case Fail():
                raise candidate_failure
            case Handoff():
                delivery.begin_continuation(handoff=True)
                return
            case Fallback(seed=seed, action=action, reason=reason):
                continuation = seed
                if continuation is not None:
                    delivery.begin_continuation()
                next_idx, next_cand = (
                    next_candidate
                    if next_candidate is not None
                    else (index + 1, candidates[index + 1])
                )
                trace_fallback_started(
                    request_id=request_id,
                    generation_id=generation_id,
                    wire_api=wire_api,
                    failed=target,
                    selected=next_cand.target,
                    failure=candidate_failure,
                    candidate_index=next_idx + 1,
                    candidate_count=len(candidates),
                    recovery_action=action.value,
                    recovery_reason=reason,
                )
    if last_failure is not None:
        raise last_failure


def _record_candidate_failure_telemetry(
    *,
    tracker: KeyHealthTracker,
    provider_id: str,
    api_key_number: int,
    model_id: str,
    failure: ExecutionFailure,
    default_cooldown_s: float,
    circuit_threshold: int,
    safe_auth_quarantine: bool,
) -> None:
    """Record rate limits, auth quarantine, or failure streaks without blaming keys for bad prompts."""
    if failure.kind in {
        FailureKind.INVALID_REQUEST,
        FailureKind.CONTEXT_WINDOW_EXCEEDED,
    }:
        return
    if failure.status_code == 404:
        # Missing/retired model must not blame an otherwise healthy API key.
        tracker.mark_model_unavailable(provider_id, model_id)
        return
    if failure.status_code == 402:
        # HTTP 402 means credits/billing required, never an invalid API key.
        tracker.mark_model_unavailable(provider_id, model_id)
        tracker.mark_paid_blocked(provider_id)
        return
    retry_after_s: float | None = None
    cause = failure.__cause__
    response = getattr(cause, "response", None) if cause is not None else None
    headers = getattr(response, "headers", None)
    if isinstance(headers, Mapping):
        obs = parse_rate_limit_headers(headers)
        retry_after_s = obs.retry_after_seconds
        tracker.record_headers(
            provider_id,
            api_key_number,
            headers,
            model_id=model_id,
        )
    tracker.record_failure(
        provider_id,
        api_key_number,
        model_id=model_id,
        is_rate_limit=failure.kind in {FailureKind.RATE_LIMIT, FailureKind.OVERLOADED},
        is_auth_error=failure.kind
        in {FailureKind.AUTHENTICATION, FailureKind.PERMISSION},
        retry_after_s=retry_after_s,
        default_cooldown_s=default_cooldown_s,
        circuit_threshold=circuit_threshold,
        safe_auth_quarantine=safe_auth_quarantine,
        error_summary=failure.message,
    )

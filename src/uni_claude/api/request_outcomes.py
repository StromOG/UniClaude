"""Log one final inference outcome after HTTP delivery and owned cleanup."""

import asyncio
import codecs
from collections.abc import Mapping
from time import monotonic

from loguru import logger
from starlette.datastructures import Headers
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from uni_claude.core.anthropic.sse import SSEEvent
from uni_claude.core.anthropic.streaming.decoder import AnthropicSSEDecoder
from uni_claude.core.quota_tracker import global_quota_tracker
from uni_claude.core.request_outcomes import (
    RequestOutcome,
    current_request_outcome,
    record_request_exception,
    record_request_failure,
    record_request_usage,
)

from .generation_paths import generation_api

_FAILURE_EVENTS = frozenset({"error", "response.error", "response.failed"})


def _extract_usage_counts(payload: Mapping[str, object]) -> tuple[int, int]:
    """Extract `(input_tokens, output_tokens)` from Anthropic, OpenAI, or Gemini SSE payloads."""
    in_tok = 0
    out_tok = 0
    # Anthropic message_start puts usage under payload["message"]["usage"]
    msg = payload.get("message")
    msg_usage = msg.get("usage") if isinstance(msg, dict) else None
    resp = payload.get("response")
    resp_usage = resp.get("usage") if isinstance(resp, dict) else None
    usage = payload.get("usage") or msg_usage or resp_usage
    if isinstance(usage, dict):
        for k in ("input_tokens", "prompt_tokens"):
            val = usage.get(k)
            if isinstance(val, int) and val > in_tok:
                in_tok = val
        for k in ("output_tokens", "completion_tokens"):
            val = usage.get(k)
            if isinstance(val, int) and val > out_tok:
                out_tok = val
    meta = payload.get("usageMetadata")
    if isinstance(meta, dict):
        pv = meta.get("promptTokenCount")
        cv = meta.get("candidatesTokenCount")
        if isinstance(pv, int) and pv > in_tok:
            in_tok = pv
        if isinstance(cv, int) and cv > out_tok:
            out_tok = cv
    return in_tok, out_tok


def _observe_event(event: SSEEvent) -> None:
    in_tok, out_tok = _extract_usage_counts(event.data)
    if in_tok or out_tok:
        record_request_usage(input_tokens=in_tok, output_tokens=out_tok)
    kind = (
        event.event
        or event.data.get("type")
        or ("error" if "error" in event.data else None)
    )
    if not isinstance(kind, str) or kind not in _FAILURE_EVENTS:
        return
    response = event.data.get("response")
    payload = response if isinstance(response, dict) else event.data
    error = payload.get("error")
    error = error if isinstance(error, dict) else payload
    reason = error.get("code") or error.get("type")
    record_request_failure(reason if isinstance(reason, str) else kind)


class RequestOutcomeMiddleware:
    """Observe inference delivery without changing its body or control flow."""

    def __init__(self, app: ASGIApp) -> None:
        self._app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        path: str = scope.get("path", "")
        if (
            scope["type"] != "http"
            or scope.get("method") != "POST"
            or generation_api(path) is None
        ):
            await self._app(scope, receive, send)
            return

        started = monotonic()
        outcome = RequestOutcome()
        status_code: int | None = None
        completed = disconnected = cancelled = False
        decoder: AnthropicSSEDecoder | None = None
        text_decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")

        async def receive_observed() -> Message:
            nonlocal disconnected
            message = await receive()
            if message["type"] == "http.disconnect":
                disconnected = True
            return message

        async def send_observed(message: Message) -> None:
            nonlocal status_code, completed, decoder, disconnected
            try:
                await send(message)
            except OSError:
                disconnected = True
                raise
            if message["type"] == "http.response.start":
                status_code = message["status"]
                raw_headers: list[tuple[bytes, bytes]] = message.get("headers", [])
                if (
                    Headers(raw=raw_headers)
                    .get("content-type", "")
                    .startswith("text/event-stream")
                ):
                    decoder = AnthropicSSEDecoder(
                        event_names=None
                        if generation_api(path) == "gemini"
                        else _FAILURE_EVENTS
                    )
            elif message["type"] == "http.response.body":
                more_body: bool = message.get("more_body", False)
                completed = not more_body
                if decoder is not None:
                    body: bytes = message.get("body", b"")
                    text = text_decoder.decode(body, final=completed)
                    for event in decoder.feed(text):
                        _observe_event(event)
                    if completed:
                        for event in decoder.finish():
                            _observe_event(event)

        token = current_request_outcome.set(outcome)
        try:
            await self._app(scope, receive_observed, send_observed)
        except asyncio.CancelledError:
            cancelled = True
            raise
        except BaseException as error:
            if not disconnected:
                record_request_exception(error)
                if status_code is None:
                    status_code = 500
            raise
        finally:
            current_request_outcome.reset(token)
            reason = outcome.failure_reason
            if reason is not None or (status_code is not None and status_code >= 400):
                result = "failure"
                reason = reason or f"http_{status_code}"
            elif (cancelled or disconnected) and not completed:
                result = "cancelled"
            elif not completed:
                result, reason = "failure", "incomplete_response"
            else:
                result = "success"
            if outcome.provider_id:
                global_quota_tracker().record_request(
                    provider_id=outcome.provider_id,
                    api_key_number=outcome.api_key_number,
                    model=outcome.model or "unknown",
                    input_tokens=outcome.input_tokens,
                    output_tokens=outcome.output_tokens,
                    failed=(result == "failure"),
                )
            logger.bind(
                event="request.completed",
                wire_api=generation_api(path),
                provider_id=outcome.provider_id,
                model=outcome.model,
                status_code=status_code,
                outcome=result,
                duration_ms=round((monotonic() - started) * 1000, 2),
                failure_reason=reason,
            ).info("Inference request {}", result)

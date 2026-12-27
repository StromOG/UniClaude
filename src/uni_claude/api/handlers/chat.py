"""Chat Completions JSON and SSE through the shared execution and delivery owners."""

from collections.abc import Mapping, Sequence
from decimal import Decimal

from fastapi.responses import JSONResponse, Response

from uni_claude.api.request_errors import (
    log_unexpected_api_exception,
    ordinary_application_error_response,
)
from uni_claude.api.response_streams import (
    chat_sse_streaming_response,
    terminal_execution_error_response,
    trace_terminal_execution_error,
)
from uni_claude.api.stream_frames import frame_data
from uni_claude.application.errors import ApplicationError, InvalidRequestError
from uni_claude.application.execution import ProviderExecutor
from uni_claude.application.ports import ModelInfoLookup, ProviderResolver
from uni_claude.application.response_collection import collect_response
from uni_claude.application.routing import ModelRouter
from uni_claude.config.settings import Settings
from uni_claude.core.anthropic.streaming.decoder import AnthropicSSEDecoder
from uni_claude.core.chat_completions.request import (
    ChatConversionError,
    ChatRequest,
)
from uni_claude.core.chat_completions.response import ChatResponseAccumulator
from uni_claude.core.diagnostics import safe_exception_message
from uni_claude.core.failures import find_execution_failure
from uni_claude.core.json_types import DecimalJsonValue, JsonValue
from uni_claude.core.openai_responses import (
    openai_error_payload,
    openai_error_type_for_failure,
)
from uni_claude.harnesses.obsidian_vault import build_obsidian_context_block


def _inject_obsidian_into_chat(request: ChatRequest) -> ChatRequest:
    query = ""
    for msg in reversed(request.messages):
        if msg.get("role") != "user":
            continue
        content = msg.get("content")
        if isinstance(content, str) and content.strip():
            query = content.strip()
            break
        if isinstance(content, list):
            parts = [
                str(part["text"])
                for part in content
                if isinstance(part, Mapping)
                and part.get("type") == "text"
                and isinstance(part.get("text"), str)
            ]
            if parts:
                query = " ".join(parts).strip()
                break
    if len(query) < 4:
        return request
    try:
        block = build_obsidian_context_block(query)
    except (OSError, ValueError):
        return request
    if not block:
        return request
    messages_copy = list(request.messages)
    if (
        messages_copy
        and messages_copy[0].get("role") == "system"
        and isinstance(messages_copy[0].get("content"), str)
    ):
        first = dict(messages_copy[0])
        first["content"] = f"{first['content']}\n\n{block}"
        messages_copy[0] = first
    else:
        messages_copy.insert(0, {"role": "system", "content": block})
    return request.model_copy(update={"messages": messages_copy})


def _to_json_value(value: DecimalJsonValue) -> JsonValue:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, Mapping):
        return {key: _to_json_value(item) for key, item in value.items()}
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return [_to_json_value(item) for item in value]
    return value


class ChatHandler:
    def __init__(
        self,
        settings: Settings,
        provider_resolver: ProviderResolver,
        *,
        generation_id: int | None = None,
        request_headers: Mapping[str, str] | None = None,
        model_info_lookup: ModelInfoLookup | None = None,
        model_router: ModelRouter | None = None,
    ) -> None:
        self._settings = settings
        self._router = model_router or ModelRouter(
            settings, model_info_lookup=model_info_lookup
        )
        self._executor = ProviderExecutor(
            provider_resolver,
            generation_id=generation_id,
            request_headers=request_headers,
            model_info_lookup=model_info_lookup,
            log_raw_payloads=settings.log_raw_api_payloads,
            default_cooldown_s=float(settings.smart_key_cooldown_seconds),
            circuit_threshold=settings.smart_circuit_breaker_threshold,
            safe_auth_quarantine=settings.smart_safe_failover_on_auth,
        )

    async def create(self, request: ChatRequest, *, request_id: str) -> Response:
        try:
            enriched = _inject_obsidian_into_chat(request)
            routed = self._router.resolve_chat_request(enriched)
            body = self._executor.stream_chat(
                routed, request_id=request_id, raw_log_payload=enriched.body
            )
            if request.stream:
                return await chat_sse_streaming_response(
                    body,
                    request_id=request_id,
                    pre_start_error_response=lambda error: self._error(
                        error, request_id
                    ),
                )
            aggregate = ChatResponseAccumulator()
            decoder = AnthropicSSEDecoder()

            def consume(frame: str) -> None:
                if frame.strip() == "data: [DONE]":
                    aggregate.finish()
                elif (payload := frame_data(frame)) is not None:
                    aggregate.feed(payload)

            for frame in await collect_response(body, protocol="chat"):
                for event in decoder.feed_frames(frame):
                    consume(event)
            return JSONResponse(content=_to_json_value(aggregate.result()))
        except (Exception, BaseExceptionGroup) as error:
            return self._error(error, request_id)

    def _error(self, error: BaseException, request_id: str) -> JSONResponse:
        if isinstance(error, ChatConversionError):
            error = InvalidRequestError(str(error))
        if isinstance(error, ApplicationError):
            return ordinary_application_error_response(
                error, wire_api="chat", request_id=request_id
            )
        failure = find_execution_failure(error)
        status = failure.status_code if failure is not None else 500
        if failure is None:
            log_unexpected_api_exception(
                self._settings,
                error,
                context="CREATE_CHAT_ERROR",
                request_id=request_id,
            )
        kind = openai_error_type_for_failure(failure) if failure else "api_error"
        trace_terminal_execution_error(
            wire_api="chat",
            request_id=request_id,
            status_code=status,
            error_type=kind,
            error=error,
        )
        return terminal_execution_error_response(
            status_code=status,
            content=openai_error_payload(
                message=safe_exception_message(failure or error), error_type=kind
            ),
        )

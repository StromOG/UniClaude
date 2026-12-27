"""OpenAI Responses API product flow for Codex clients."""

from collections.abc import Mapping, Sequence
from decimal import Decimal

from fastapi.responses import JSONResponse

from uni_claude.api.request_errors import (
    http_status_for_unexpected_api_exception,
    log_unexpected_api_exception,
    ordinary_application_error_response,
)
from uni_claude.api.request_ids import new_request_id
from uni_claude.api.response_streams import (
    openai_responses_sse_streaming_response,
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
from uni_claude.core.diagnostics import safe_exception_message
from uni_claude.core.failures import ExecutionFailure, find_execution_failure
from uni_claude.core.json_types import DecimalJsonValue, JsonObject, JsonValue
from uni_claude.core.openai_responses import (
    OPENAI_RESPONSES_SSE_HEADERS,
    OpenAIResponsesRequest,
    openai_error_payload,
    openai_error_type_for_failure,
    openai_failure_payload,
)
from uni_claude.core.request_outcomes import record_request_route
from uni_claude.harnesses.obsidian_vault import build_obsidian_context_block


def _inject_obsidian_into_responses(
    request_data: OpenAIResponsesRequest,
) -> OpenAIResponsesRequest:
    query = ""
    raw_input = request_data.input
    if isinstance(raw_input, str):
        query = raw_input.strip()
    elif isinstance(raw_input, list):
        for item in reversed(raw_input):
            if not isinstance(item, Mapping) or item.get("role") != "user":
                continue
            content = item.get("content")
            if isinstance(content, str) and content.strip():
                query = content.strip()
                break
            if isinstance(content, list):
                parts = [
                    str(part["text"])
                    for part in content
                    if isinstance(part, Mapping)
                    and isinstance(part.get("text"), str)
                ]
                if parts:
                    query = " ".join(parts).strip()
                    break
    if len(query) < 4:
        return request_data
    try:
        block = build_obsidian_context_block(query)
    except (OSError, ValueError):
        return request_data
    if not block:
        return request_data
    existing = request_data.instructions
    merged = f"{existing}\n\n{block}" if isinstance(existing, str) and existing.strip() else block
    return request_data.model_copy(update={"instructions": merged})


def _to_json_value(value: DecimalJsonValue) -> JsonValue:
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, Mapping):
        return {key: _to_json_value(item) for key, item in value.items()}
    if isinstance(value, Sequence) and not isinstance(value, (str, bytes, bytearray)):
        return [_to_json_value(item) for item in value]
    return value


class ResponsesHandler:
    """Handle streaming and non-streaming OpenAI Responses-compatible requests."""

    def __init__(
        self,
        settings: Settings,
        provider_resolver: ProviderResolver,
        *,
        model_router: ModelRouter | None = None,
        provider_executor: ProviderExecutor | None = None,
        generation_id: int | None = None,
        request_headers: Mapping[str, str] | None = None,
        model_info_lookup: ModelInfoLookup | None = None,
    ) -> None:
        self._settings = settings
        self._model_router = model_router or ModelRouter(
            settings, model_info_lookup=model_info_lookup
        )
        self._provider_executor = provider_executor or ProviderExecutor(
            provider_resolver,
            generation_id=generation_id,
            log_raw_payloads=settings.log_raw_api_payloads,
            request_headers=request_headers,
            model_info_lookup=model_info_lookup,
            default_cooldown_s=float(settings.smart_key_cooldown_seconds),
            circuit_threshold=settings.smart_circuit_breaker_threshold,
            safe_auth_quarantine=settings.smart_safe_failover_on_auth,
        )

    async def create(
        self, request_data: OpenAIResponsesRequest, *, request_id: str | None = None
    ) -> object:
        """Create a streaming OpenAI Responses-compatible response."""
        request_id = request_id or new_request_id()
        if not request_data.model.strip():
            raise InvalidRequestError("Responses request model must not be empty.")
        if (
            request_data.input is None
            or request_data.input == ""
            or request_data.input == []
        ):
            raise InvalidRequestError("Responses request input must not be empty.")

        try:
            enriched = _inject_obsidian_into_responses(request_data)
            routed = self._model_router.resolve_responses_request(enriched)
            record_request_route(
                routed.resolved.primary.provider_id,
                routed.resolved.primary.provider_model,
            )
            streamed = self._provider_executor.stream_responses(
                routed,
                raw_log_payload=lambda: enriched.model_dump(
                    mode="json", exclude_none=True
                ),
                request_id=request_id,
            )
            if request_data.stream is False:
                frames = await collect_response(streamed, protocol="responses")
                completed_payload: JsonObject | None = None
                for frame in frames:
                    payload = frame_data(frame)
                    if payload is not None and payload.get("type") == "response.completed":
                        resp_obj = payload.get("response")
                        if isinstance(resp_obj, Mapping):
                            completed_payload = {
                                key: _to_json_value(item)
                                for key, item in resp_obj.items()
                            }
                if completed_payload is None:
                    raise InvalidRequestError(
                        "Responses stream completed without a final response object."
                    )
                return JSONResponse(content=completed_payload)
            return await openai_responses_sse_streaming_response(
                streamed,
                headers=OPENAI_RESPONSES_SSE_HEADERS,
                pre_start_error_response=lambda exc: self._pre_start_error_response(
                    exc, request_id=request_id
                ),
                request_id=request_id,
            )
        except ApplicationError:
            raise
        except ExecutionFailure as exc:
            return self._execution_failure_response(exc, request_id=request_id)
        except Exception as exc:
            failure = find_execution_failure(exc)
            if failure is not None:
                return self._execution_failure_response(failure, request_id=request_id)
            log_unexpected_api_exception(
                self._settings,
                exc,
                context="CREATE_RESPONSE_ERROR",
            )
            return JSONResponse(
                status_code=http_status_for_unexpected_api_exception(exc),
                content=openai_error_payload(
                    message=safe_exception_message(exc),
                    error_type="api_error",
                ),
            )

    def _pre_start_error_response(
        self, exc: BaseException, *, request_id: str
    ) -> JSONResponse:
        if isinstance(exc, ApplicationError):
            return ordinary_application_error_response(
                exc,
                wire_api="responses",
                request_id=request_id,
            )
        failure = find_execution_failure(exc)
        if failure is not None:
            return self._execution_failure_response(failure, request_id=request_id)
        log_unexpected_api_exception(
            self._settings,
            exc,
            context="CREATE_RESPONSE_STREAM_START_ERROR",
            request_id=request_id,
        )
        status_code = http_status_for_unexpected_api_exception(exc)
        trace_terminal_execution_error(
            wire_api="responses",
            request_id=request_id,
            status_code=status_code,
            error_type="api_error",
            error=exc,
        )
        return terminal_execution_error_response(
            status_code=status_code,
            content=openai_error_payload(
                message=safe_exception_message(exc),
                error_type="api_error",
            ),
        )

    def _execution_failure_response(
        self,
        failure: ExecutionFailure,
        *,
        request_id: str,
    ) -> JSONResponse:
        error_type = openai_error_type_for_failure(failure)
        trace_terminal_execution_error(
            wire_api="responses",
            request_id=request_id,
            status_code=failure.status_code,
            error_type=error_type,
            error=failure,
        )
        return terminal_execution_error_response(
            status_code=failure.status_code,
            content=openai_failure_payload(failure),
        )

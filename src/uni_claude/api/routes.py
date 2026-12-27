"""FastAPI route handlers."""

import json
from collections.abc import Mapping
from typing import Annotated, Any, cast

from fastapi import APIRouter, Body, Depends, Header, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from loguru import logger
from pydantic import ValidationError

from uni_claude.application.errors import ApplicationError, InvalidRequestError
from uni_claude.application.ports import ProviderResolver, RequestRuntimeLease
from uni_claude.application.routing import ModelRouter, supports_native_messages
from uni_claude.config.model_refs import parse_provider_type
from uni_claude.config.settings import Settings
from uni_claude.core.anthropic import (
    MessagesRequest,
    NativeTokenCountRequest,
    TokenCountRequest,
    get_token_count,
)
from uni_claude.core.anthropic.native import (
    NativeMessagesError,
    validate_messages_json,
)
from uni_claude.core.anthropic.passthrough import NativeMessagesRequest
from uni_claude.core.chat_completions.request import ChatRequest
from uni_claude.core.gemini import GeminiRequest
from uni_claude.core.json_types import JsonObject
from uni_claude.core.openai_responses import OpenAIResponsesRequest
from uni_claude.core.response_cache import (
    JsonValue,
    global_response_cache,
    make_cache_key,
)
from uni_claude.core.trace import trace_event

from .admin_security import require_loopback_admin
from .dependencies import (
    get_services,
    get_settings,
    require_anthropic_proxy_auth,
    require_gemini_proxy_auth,
    require_proxy_auth,
    resolve_provider,
)
from .handlers import MessagesHandler, ResponsesHandler, TokenCountHandler
from .handlers.chat import ChatHandler
from .handlers.gemini import GeminiHandler
from .inline_commands import (
    try_handle_inline_command,
    try_handle_inline_command_chat,
    try_handle_inline_command_responses,
)
from .inline_system_turns import normalize_inline_system_turns
from .model_catalog import (
    ModelCatalogView,
    ModelsListResponse,
    build_models_list_response,
    build_muse_models_list_response,
)
from .ports import ApiServices
from .request_errors import ordinary_application_error_response
from .request_ids import get_request_id
from .response_streams import bind_response_lifetime

router = APIRouter()


def _unique_json_fields(pairs: list[tuple[str, JsonValue]]) -> JsonObject:
    result: JsonObject = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"Duplicate JSON field: {key}")
        result[key] = value
    return result


@router.post("/v1beta/models/{resource:path}")
@router.post("/v1/models/{resource:path}")
async def create_gemini_response(
    resource: str,
    request: Request,
    request_data: Annotated[dict[str, Any], Body()],
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_gemini_proxy_auth),
):
    try:
        json.loads(await request.body(), object_pairs_hook=_unique_json_fields)
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    model, separator, action = resource.rpartition(":")
    if not separator or action not in {"generateContent", "streamGenerateContent"}:
        raise HTTPException(status_code=404, detail="Unknown Gemini generation method")
    if not model.strip() or any(
        not segment or segment in {".", ".."} or any(char.isspace() for char in segment)
        for segment in model.split("/")
    ):
        raise HTTPException(status_code=400, detail="Invalid model resource")
    streaming = action == "streamGenerateContent"
    alt = request.query_params.getlist("alt")
    if (
        len(alt) > 1
        or (streaming and alt != ["sse"])
        or (not streaming and alt not in ([], ["json"]))
    ):
        raise HTTPException(
            status_code=400,
            detail="Streaming requires alt=sse; JSON generation accepts alt=json",
        )
    if "model" in request_data:
        raise HTTPException(status_code=400, detail="Specify the model in the URL only")
    try:
        data = GeminiRequest.model_validate({**request_data, "model": model})
    except ValidationError as error:
        raise RequestValidationError(
            [{**item, "loc": ("body", *item["loc"])} for item in error.errors()],
            body=request_data,
        ) from error
    lease = await services.requests.acquire()
    try:
        await lease.wait_for_token_estimation()
        snapshot_fn = getattr(services.requests, "catalog_snapshot", None)
        catalog_infos = snapshot_fn().model_infos if callable(snapshot_fn) else ()
        model_router = ModelRouter(
            lease.settings,
            catalog_infos=catalog_infos,
            model_info_lookup=lease.model_info,
        )
        handler = GeminiHandler(
            lease.settings,
            _provider_resolver(lease),
            generation_id=lease.generation_id,
            request_headers={
                key: value
                for key, value in request.headers.items()
                if key.lower() not in {"authorization", "x-api-key", "x-goog-api-key"}
            },
            model_info_lookup=lease.model_info,
            model_router=model_router,
        )
        response = await handler.create(
            data, streaming=streaming, request_id=get_request_id(request)
        )
    except BaseException:
        await lease.release()
        raise
    return await bind_response_lifetime(response, lease.release)


def _provider_resolver(lease: RequestRuntimeLease) -> ProviderResolver:
    return lambda provider_type, api_key_number: resolve_provider(
        provider_type, api_key_number, lease=lease
    )


@router.post("/v1/chat/completions")
async def create_chat_completion(
    request: Request,
    request_data: ChatRequest,
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_proxy_auth),
):
    fast = await try_handle_inline_command_chat(
        request_data.body().get("messages"),
        model=str(request_data.body().get("model") or ""),
        stream=request_data.stream,
        services=services,
    )
    if fast is not None:
        return fast
    raw_body = request_data.body()
    cache = global_response_cache()
    cache_key: str | None = None
    temp_val = raw_body.get("temperature")
    temp_float = float(temp_val) if isinstance(temp_val, int | float) else None
    if cache.enabled and not request_data.stream and not raw_body.get("tools"):
        cache_key = make_cache_key(
            messages=raw_body.get("messages"),
            model=str(raw_body.get("model") or ""),
            temperature=temp_float,
        )
        hit = cache.get(cache_key, temperature=temp_float)
        if hit is not None:
            return JSONResponse(
                hit.payload,
                headers={"X-Uni-Claude-Cache": "HIT"},
            )
    lease = await services.requests.acquire()
    try:
        await lease.wait_for_token_estimation()
        snapshot_fn = getattr(services.requests, "catalog_snapshot", None)
        catalog_infos = snapshot_fn().model_infos if callable(snapshot_fn) else ()
        model_router = ModelRouter(
            lease.settings,
            catalog_infos=catalog_infos,
            model_info_lookup=lease.model_info,
        )
        handler = ChatHandler(
            lease.settings,
            _provider_resolver(lease),
            generation_id=lease.generation_id,
            request_headers=request.headers,
            model_info_lookup=lease.model_info,
            model_router=model_router,
        )
        response = await handler.create(
            request_data, request_id=get_request_id(request)
        )
        if cache_key is not None and isinstance(response, JSONResponse):
            try:
                body_bytes = bytes(response.body)
                decoded: object = json.loads(body_bytes.decode("utf-8"))
                if isinstance(decoded, dict):
                    usage_obj = decoded.get("usage")
                    saved_tok = 0
                    if isinstance(usage_obj, dict):
                        tot = usage_obj.get("total_tokens")
                        if isinstance(tot, int):
                            saved_tok = tot
                    cache.put(
                        cache_key,
                        cast(JsonObject, decoded),
                        provider_id=str(decoded.get("model") or "proxy"),
                        model_id=str(decoded.get("model") or "proxy"),
                        saved_tokens=saved_tok,
                        temperature=temp_float,
                    )
                    response.headers["X-Uni-Claude-Cache"] = "MISS"
            except Exception:
                pass
    except BaseException:
        await lease.release()
        raise
    return await bind_response_lifetime(response, lease.release)


@router.api_route("/v1/chat/completions", methods=["HEAD", "OPTIONS"])
async def probe_chat(_auth=Depends(require_proxy_auth)):
    return _probe_response("POST, HEAD, OPTIONS")


async def _create_messages_response(
    services: ApiServices,
    request_data: MessagesRequest | JsonObject,
    *,
    request_id: str,
    request_headers: Mapping[str, str] | None = None,
) -> object:
    if isinstance(request_data, dict):
        fast = await try_handle_inline_command(request_data, services=services)
        if fast is not None:
            return fast
    lease: RequestRuntimeLease | None = None
    try:
        lease = await services.requests.acquire()
        snapshot_fn = getattr(services.requests, "catalog_snapshot", None)
        catalog_infos = snapshot_fn().model_infos if callable(snapshot_fn) else ()
        router = ModelRouter(
            lease.settings,
            catalog_infos=catalog_infos,
            model_info_lookup=lease.model_info,
        )
        raw = (
            request_data.model_dump(mode="json", exclude_unset=True)
            if isinstance(request_data, MessagesRequest)
            else request_data
        )
        model = raw.get("model")
        resolved = (
            router.resolve(model) if isinstance(model, str) and model.strip() else None
        )
        native = resolved is not None and supports_native_messages(
            resolved.primary.provider_id
        )
        native_request = None
        if native:
            try:
                native_request = NativeMessagesRequest(raw)
            except NativeMessagesError as error:
                raise InvalidRequestError(str(error)) from error
        else:
            if not isinstance(request_data, MessagesRequest):
                raw = normalize_inline_system_turns(raw)
                try:
                    request_data = MessagesRequest.model_validate(raw)
                except ValidationError as error:
                    raise RequestValidationError(
                        [
                            {**item, "loc": ("body", *item["loc"])}
                            for item in error.errors()
                        ],
                        body=raw,
                    ) from error
            await lease.wait_for_token_estimation()
        handler = MessagesHandler(
            lease.settings,
            web_tools=services.web_tools,
            provider_resolver=_provider_resolver(lease),
            model_router=router,
            token_counter=get_token_count,
            generation_id=lease.generation_id,
            request_headers=request_headers,
            model_info_lookup=lease.model_info,
        )
        if native_request is not None:
            assert resolved is not None
            response = await handler.create_native(
                router.route_native_messages(native_request, resolved),
                request_id=request_id,
            )
        else:
            assert isinstance(request_data, MessagesRequest)
            response = await handler.create(request_data, request_id=request_id)
    except ApplicationError as exc:
        if lease is not None:
            await lease.release()
        return ordinary_application_error_response(
            exc,
            wire_api="messages",
            request_id=request_id,
        )
    except BaseException:
        if lease is not None:
            await lease.release()
        raise
    assert lease is not None
    return await bind_response_lifetime(response, lease.release)


async def _create_responses_response(
    services: ApiServices,
    request_data: OpenAIResponsesRequest,
    *,
    request_id: str,
    request_headers: Mapping[str, str] | None = None,
) -> object:
    dumped = request_data.model_dump(mode="json", exclude_unset=True)
    fast = await try_handle_inline_command_responses(
        dumped.get("input"),
        model=str(dumped.get("model") or ""),
        stream=bool(dumped.get("stream")),
        services=services,
    )
    if fast is not None:
        return fast
    lease: RequestRuntimeLease | None = None
    try:
        lease = await services.requests.acquire()
        await lease.wait_for_token_estimation()
        snapshot_fn = getattr(services.requests, "catalog_snapshot", None)
        catalog_infos = snapshot_fn().model_infos if callable(snapshot_fn) else ()
        model_router = ModelRouter(
            lease.settings,
            catalog_infos=catalog_infos,
            model_info_lookup=lease.model_info,
        )
        handler = ResponsesHandler(
            lease.settings,
            provider_resolver=_provider_resolver(lease),
            model_router=model_router,
            generation_id=lease.generation_id,
            request_headers=request_headers,
            model_info_lookup=lease.model_info,
        )
        response = await handler.create(request_data, request_id=request_id)
    except ApplicationError as exc:
        if lease is not None:
            await lease.release()
        return ordinary_application_error_response(
            exc,
            wire_api="responses",
            request_id=request_id,
        )
    except BaseException:
        if lease is not None:
            await lease.release()
        raise
    assert lease is not None
    return await bind_response_lifetime(response, lease.release)


def _probe_response(allow: str) -> Response:
    return Response(status_code=204, headers={"Allow": allow})


@router.post("/v1/messages")
async def create_message(
    request: Request,
    request_data: Annotated[dict[str, Any], Body()],
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_anthropic_proxy_auth),
):
    """Create a message (JSON by default; stream=true returns Anthropic SSE)."""
    return await _create_messages_response(
        services,
        cast(JsonObject, request_data),
        request_id=get_request_id(request),
        request_headers=request.headers,
    )


@router.api_route("/v1/messages", methods=["HEAD", "OPTIONS"])
async def probe_messages(_auth=Depends(require_anthropic_proxy_auth)):
    return _probe_response("POST, HEAD, OPTIONS")


@router.post("/mcp", include_in_schema=False)
async def mcp_endpoint(
    request: Request,
    payload: Annotated[dict[str, Any], Body()],
    services: ApiServices = Depends(get_services),
):
    """Localhost MCP Streamable HTTP JSON-RPC endpoint for Claude Code and Desktop."""
    require_loopback_admin(request)
    response = await services.admin.mcp_request(cast(JsonObject, payload))
    if response is None:
        return Response(status_code=202)
    return JSONResponse(response)


@router.post("/v1/responses")
async def create_response(
    request: Request,
    request_data: OpenAIResponsesRequest,
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_proxy_auth),
):
    """Create an OpenAI Responses-compatible response through this proxy."""
    return await _create_responses_response(
        services,
        request_data,
        request_id=get_request_id(request),
        request_headers=request.headers,
    )


@router.api_route("/v1/responses", methods=["HEAD", "OPTIONS"])
async def probe_responses(_auth=Depends(require_proxy_auth)):
    return _probe_response("POST, HEAD, OPTIONS")


@router.post("/v1/messages/count_tokens")
async def count_tokens(
    request: Request,
    request_data: Annotated[dict[str, Any], Body()],
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_anthropic_proxy_auth),
):
    """Count tokens for a request."""
    lease = await services.requests.acquire()
    try:
        model_router = ModelRouter(lease.settings)
        model = request_data.get("model")
        if isinstance(model, str) and not model.strip():
            raise InvalidRequestError("Messages model must not be empty.")
        resolved = (
            model_router.resolve(model)
            if isinstance(model, str) and model.strip()
            else None
        )
        try:
            if resolved is not None and supports_native_messages(
                resolved.primary.provider_id
            ):
                validate_messages_json(request_data)
                counted = NativeTokenCountRequest.model_validate(request_data)
            else:
                request_data = normalize_inline_system_turns(
                    cast(JsonObject, request_data)
                )
                counted = TokenCountRequest.model_validate(request_data)
        except NativeMessagesError as error:
            raise InvalidRequestError(str(error)) from error
        except ValidationError as error:
            raise RequestValidationError(
                [{**item, "loc": ("body", *item["loc"])} for item in error.errors()],
                body=request_data,
            ) from error
        await lease.wait_for_token_estimation()
        handler = TokenCountHandler(
            lease.settings, model_router=model_router, token_counter=get_token_count
        )
        return handler.count(
            counted, request_id=get_request_id(request), resolved=resolved
        )
    finally:
        await lease.release()


@router.api_route("/v1/messages/count_tokens", methods=["HEAD", "OPTIONS"])
async def probe_count_tokens(_auth=Depends(require_anthropic_proxy_auth)):
    return _probe_response("POST, HEAD, OPTIONS")


@router.get("/")
async def root(
    settings: Settings = Depends(get_settings),
    _auth=Depends(require_proxy_auth),
):
    return {
        "status": "ok",
        "provider": parse_provider_type(settings.model),
        "model": settings.model,
    }


@router.api_route("/", methods=["HEAD", "OPTIONS"])
async def probe_root():
    return _probe_response("GET, HEAD, OPTIONS")


@router.get("/health")
async def health():
    return {"status": "healthy"}


@router.api_route("/health", methods=["HEAD", "OPTIONS"])
async def probe_health():
    return _probe_response("GET, HEAD, OPTIONS")


@router.get(
    "/v1/models",
    response_model=ModelsListResponse,
    response_model_exclude_none=True,
)
async def list_models(
    view: ModelCatalogView | None = None,
    x_uni_claude_model_view: ModelCatalogView | None = Header(default=None),
    x_uc_model_view: ModelCatalogView | None = Header(default=None),
    x_fcc_model_view: ModelCatalogView | None = Header(default=None),
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_proxy_auth),
):
    """List the model ids this proxy advertises to compatible clients."""
    trace_event(stage="ingress", event="uni_claude.api.models.list", source="api")
    snapshot = services.requests.catalog_snapshot()
    return build_models_list_response(
        snapshot.settings,
        snapshot,
        view=(
            view
            or x_uni_claude_model_view
            or x_uc_model_view
            or x_fcc_model_view
            or ModelCatalogView.CLAUDE
        ),
    )


@router.get(
    "/muse-code/models",
    response_model=ModelsListResponse,
    response_model_exclude_none=True,
)
async def list_muse_models(
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_proxy_auth),
):
    """List the direct Responses models expected by Muse Code."""
    trace_event(stage="ingress", event="uni_claude.api.models.list", source="api")
    snapshot = services.requests.catalog_snapshot()
    return build_muse_models_list_response(snapshot.settings, snapshot)


@router.post("/stop")
async def stop_cli(
    services: ApiServices = Depends(get_services),
    _auth=Depends(require_proxy_auth),
):
    """Stop all CLI sessions and pending tasks."""
    result = await services.tasks.stop_all()
    if result is None:
        raise HTTPException(status_code=503, detail="Messaging system not initialized")
    if result.source is not None:
        logger.info("STOP_CLI: source={} cancelled_count=N/A", result.source)
        return {"status": "stopped", "source": result.source}

    count = result.cancelled_count or 0
    trace_event(
        stage="ingress",
        event="uni_claude.api.cli.stop_via_messaging_workflow",
        source="api",
        cancelled_nodes=count,
    )
    logger.info("STOP_CLI: source=messaging_workflow cancelled_count={}", count)
    return {"status": "stopped", "cancelled_count": count}

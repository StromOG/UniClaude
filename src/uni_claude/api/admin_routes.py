"""Local admin UI routes and APIs."""

from collections.abc import Awaitable, Callable, Mapping
from pathlib import Path
from time import perf_counter

import httpx
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    Response,
)
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from loguru import logger
from pydantic import BaseModel, Field

from uni_claude.application.connected_accounts import (
    ConnectedAccountLoginMode,
)
from uni_claude.application.errors import ApplicationError
from uni_claude.application.model_catalog import read_model_catalog
from uni_claude.application.model_metadata import ProviderModelRefreshResult
from uni_claude.config.admin.custom_providers import CustomProviderMutation
from uni_claude.config.admin.manifest import FIELD_BY_KEY
from uni_claude.config.errors import ConfigConflictError
from uni_claude.config.provider_catalog import (
    PROVIDER_CATALOG,
    ProviderAuthKind,
)
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.core.version import package_version

from .admin_security import require_loopback_admin
from .dependencies import get_services
from .ports import ApiServices

router = APIRouter()

STATIC_DIR = Path(__file__).resolve().parent / "admin_static"
REACT_DIST_DIR = STATIC_DIR / "react_dist"
PACKAGE_ASSETS_DIR = Path(__file__).resolve().parent.parent / "assets"
_ADMIN_ASSET_VERSION_PLACEHOLDER = "__UC_VERSION__"
_ADMIN_ASSET_MEDIA_TYPES = {
    ".js": "text/javascript",
    ".mjs": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".json": "application/json",
    ".map": "application/json",
}
_ADMIN_ASSET_FILENAMES = frozenset(
    {
        "admin.css",
        "admin.js",
        "ui_customizer.js",
        "form_controls.js",
        "app-icon.svg",
        "app-icon.png",
        "uc-logo.png",
        "code_sessions.css",
        "code_sessions.js",
        "session_layout.css",
        "session_ui.js",
        "model_combobox.js",
        "api_key_editor.js",
        "popover.html",
        *(
            f"providers/{provider.logo_filename}"
            for provider in PROVIDER_CATALOG.values()
        ),
    }
)
_LOCAL_PROVIDER_CHECK_FAILURE_MESSAGE = (
    "Could not connect. Verify the URL and that the local provider is running."
)


class AdminConfigPayload(BaseModel):
    """Partial config update submitted by the admin UI."""

    values: JsonObject = Field(default_factory=dict, repr=False)
    custom_provider: CustomProviderMutation | None = None


class ConnectedAccountLoginPayload(BaseModel):
    """Interactive connected-account login selection."""

    mode: ConnectedAccountLoginMode | None = None


class ConfigImportPayload(BaseModel):
    """Validated bulk config import submitted by Admin or CLI."""

    values: dict[str, str] = Field(default_factory=dict, repr=False)


class SmartKeyDetectPayload(BaseModel):
    """One pasted API key sent only for local format classification."""

    api_key: str = Field(default="", repr=False)


class SmartKeySetupPayload(BaseModel):
    """One-paste API key onboarding request."""

    api_key: str = Field(default="", repr=False)
    provider_id: str | None = None
    set_default_model: bool = False
    enable_smart_routing: bool = True
    strategy: str | None = None
    assign_tier: str | None = None
    add_to_fallbacks: bool = False
    cross_provider_failover: bool | None = None
    preemptive_headroom_pct: int | None = None


class AutostartLaunchPayload(BaseModel):
    """Launch Uni-Claude silently or in system tray from Admin."""

    mode: str | None = None


class FusionPayload(BaseModel):
    """Multi-model parallel synthesis request."""

    prompt: str = Field(default="")
    max_models: int = Field(default=3, ge=2, le=6)
    models: list[str] = Field(default_factory=list)
    judge_model: str | None = None


class CommandExecutePayload(BaseModel):
    """One Uni-Claude `/uni-*` command executed via Web UI or integrations."""

    command: str = ""
    interface: str = "panel"


class EcosystemUpdatePayload(BaseModel):
    """Unified ecosystem preference patch."""

    values: JsonObject = Field(default_factory=dict)


def _asset_path(filename: str) -> Path:
    asset_dir = (
        PACKAGE_ASSETS_DIR
        if filename in {"app-icon.svg", "app-icon.png"}
        else STATIC_DIR
    )
    path = asset_dir / filename
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Admin asset not found")
    return path


def _asset_response(filename: str) -> FileResponse:
    path = _asset_path(filename)
    return FileResponse(path, media_type=_ADMIN_ASSET_MEDIA_TYPES[path.suffix])


def _safe_dist_file(rel_path: str) -> Path | None:
    if not REACT_DIST_DIR.is_dir():
        return None
    root = REACT_DIST_DIR.resolve()
    candidate = (root / rel_path).resolve()
    if candidate != root and root not in candidate.parents:
        return None
    return candidate if candidate.is_file() else None


def admin_page_response(*, legacy: bool = False) -> HTMLResponse:
    if not legacy:
        react_index = _safe_dist_file("index.html")
        if react_index is not None:
            return HTMLResponse(
                react_index.read_text(encoding="utf-8"),
                headers={
                    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
                    "Pragma": "no-cache",
                },
            )
    template = _asset_path("index.html").read_text(encoding="utf-8")
    return HTMLResponse(
        template.replace(_ADMIN_ASSET_VERSION_PLACEHOLDER, package_version())
    )


@router.get("/admin", include_in_schema=False)
@router.get("/admin/models", include_in_schema=False)
@router.get("/admin/models/{subpath:path}", include_in_schema=False)
@router.get("/admin/playground", include_in_schema=False)
@router.get("/admin/keys", include_in_schema=False)
@router.get("/admin/agents", include_in_schema=False)
@router.get("/admin/analytics", include_in_schema=False)
@router.get("/admin/settings", include_in_schema=False)
@router.get("/admin/overview", include_in_schema=False)
@router.get("/admin/quota", include_in_schema=False)
@router.get("/admin/model_config", include_in_schema=False)
@router.get("/admin/messaging", include_in_schema=False)
@router.get("/admin/integrations", include_in_schema=False)
@router.get("/admin/free_hub", include_in_schema=False)
@router.get("/admin/autostart", include_in_schema=False)
@router.get("/admin/diagnostics", include_in_schema=False)
@router.get("/admin/logs", include_in_schema=False)
@router.get("/admin/obsidian", include_in_schema=False)
@router.get("/admin/obsidian/{subpath:path}", include_in_schema=False)
@router.get("/admin/appearance", include_in_schema=False)
def admin_page(request: Request, subpath: str | None = None):
    require_loopback_admin(request)
    return admin_page_response()


@router.get("/admin/legacy", include_in_schema=False)
def admin_legacy_page(request: Request):
    require_loopback_admin(request)
    return admin_page_response(legacy=True)


@router.get("/admin/popover", include_in_schema=False)
def admin_popover_page(request: Request):
    require_loopback_admin(request)
    return HTMLResponse(_asset_path("popover.html").read_text(encoding="utf-8"))


@router.get("/admin/uc-logo.png", include_in_schema=False)
@router.get("/admin/app-icon.png", include_in_schema=False)
@router.get("/admin/app-icon.svg", include_in_schema=False)
def admin_root_icon(request: Request):
    require_loopback_admin(request)
    filename = request.url.path.rsplit("/", 1)[-1]
    dist_file = _safe_dist_file(filename)
    if dist_file is not None:
        return FileResponse(
            dist_file,
            media_type=_ADMIN_ASSET_MEDIA_TYPES.get(
                dist_file.suffix.lower(), "application/octet-stream"
            ),
        )
    return _asset_response(filename)


@router.get("/admin/providers/{filename}", include_in_schema=False)
def admin_provider_logo(filename: str, request: Request):
    require_loopback_admin(request)
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(status_code=404, detail="Admin asset not found")
    dist_file = _safe_dist_file(f"providers/{filename}")
    if dist_file is not None:
        return FileResponse(
            dist_file,
            media_type=_ADMIN_ASSET_MEDIA_TYPES.get(
                dist_file.suffix.lower(), "image/svg+xml"
            ),
        )
    return _asset_response(f"providers/{filename}")


@router.get("/admin/assets/{version}/{filename:path}", include_in_schema=False)
async def admin_asset(version: str, filename: str, request: Request):
    require_loopback_admin(request)
    if version != package_version() or filename not in _ADMIN_ASSET_FILENAMES:
        raise HTTPException(status_code=404, detail="Admin asset not found")
    return _asset_response(filename)


@router.get("/admin/assets/{filename}", include_in_schema=False)
async def admin_react_asset(filename: str, request: Request):
    require_loopback_admin(request)
    dist_file = _safe_dist_file(f"assets/{filename}")
    if dist_file is None:
        raise HTTPException(status_code=404, detail="Admin asset not found")
    return FileResponse(
        dist_file,
        media_type=_ADMIN_ASSET_MEDIA_TYPES.get(
            dist_file.suffix.lower(), "application/octet-stream"
        ),
    )


@router.get("/admin/api/config")
async def get_admin_config(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await services.admin.admin_config()


@router.post("/admin/api/config/apply")
async def apply_admin_config(
    payload: AdminConfigPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    try:
        if payload.custom_provider is not None:
            return await services.admin.apply_admin_config(
                _filtered_values(payload.values), payload.custom_provider
            )
        return await services.admin.apply_admin_config(_filtered_values(payload.values))
    except ConfigConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


@router.get("/admin/api/status")
async def admin_status(
    request: Request,
    response: Response,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    # A local Admin page may reconnect after Apply changes the listening port.
    # The existing security check admits only loopback callers and origins.
    if origin := request.headers.get("origin"):
        response.headers["Access-Control-Allow-Origin"] = origin
        response.headers["Vary"] = "Origin"
    return await services.admin.admin_status()


@router.get("/admin/api/providers/{provider_id}/local-status")
async def local_provider_status(
    provider_id: str, request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    descriptor = PROVIDER_CATALOG.get(provider_id)
    if descriptor is None or descriptor.local_probe_path is None:
        raise HTTPException(status_code=404, detail="Local provider not found")
    if descriptor.base_url_env is None:
        raise AssertionError(f"Local provider {provider_id!r} has no base URL setting.")
    values = await services.admin.admin_values()
    base_url = values[descriptor.base_url_env].value
    return await _check_local_provider(
        provider_id, base_url or "", descriptor.local_probe_path
    )


@router.post("/admin/api/providers/{provider_id}/test")
async def test_provider(
    provider_id: str,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await services.admin.test_provider(provider_id)


@router.get("/admin/api/providers/disabled")
async def get_disabled_providers(request: Request):
    from uni_claude.config.paths import ecosystem_state_path
    from uni_claude.core.ecosystem_state import EcosystemStateStore

    require_loopback_admin(request)
    state = EcosystemStateStore(ecosystem_state_path()).read()
    return _no_store({"disabled_providers": list(state.disabled_providers)})


@router.post("/admin/api/providers/{provider_id}/toggle")
async def toggle_provider_enabled(
    provider_id: str,
    request: Request,
):
    from dataclasses import replace

    from uni_claude.config.paths import ecosystem_state_path
    from uni_claude.core.ecosystem_state import EcosystemState, EcosystemStateStore

    require_loopback_admin(request)
    body: object = await request.json()
    raw_enabled = body.get("enabled") if isinstance(body, dict) else None
    if not isinstance(raw_enabled, bool):
        raise HTTPException(status_code=422, detail="Expected boolean 'enabled' field.")
    pid = provider_id.strip()
    store = EcosystemStateStore(ecosystem_state_path())

    def _mutate(st: EcosystemState) -> EcosystemState:
        cur = [p for p in st.disabled_providers if p != pid]
        if not raw_enabled:
            cur.append(pid)
        return replace(st, disabled_providers=sorted(cur))

    updated = store.mutate(_mutate)
    return _no_store(
        {
            "provider_id": pid,
            "enabled": pid not in updated.disabled_providers,
            "disabled_providers": list(updated.disabled_providers),
        }
    )


@router.get("/admin/api/providers/{provider_id}/auth")
async def connected_account_status(
    provider_id: str,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    _require_connected_account_provider(provider_id)
    status = await services.admin.connected_account_status(provider_id)
    return _no_store(status.as_dict())


@router.post("/admin/api/providers/{provider_id}/auth/login")
async def start_connected_account_login(
    provider_id: str,
    payload: ConnectedAccountLoginPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    _require_connected_account_provider(provider_id)
    account = await services.admin.connected_account_status(provider_id)
    mode = payload.mode or account.default_login_mode
    if mode not in account.supported_login_modes:
        raise HTTPException(
            status_code=422,
            detail="Login mode is not supported by this provider.",
        )
    try:
        status = await services.admin.start_connected_account_login(provider_id, mode)
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=(f"Could not start connected-account login ({type(exc).__name__})."),
        ) from exc
    return _no_store(status.as_dict())


@router.post("/admin/api/providers/{provider_id}/auth/cancel")
async def cancel_connected_account_login(
    provider_id: str,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    _require_connected_account_provider(provider_id)
    status = await services.admin.cancel_connected_account_login(provider_id)
    return _no_store(status.as_dict())


@router.delete("/admin/api/providers/{provider_id}/auth")
async def disconnect_connected_account(
    provider_id: str,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    _require_connected_account_provider(provider_id)
    status = await services.admin.disconnect_connected_account(provider_id)
    return _no_store(status.as_dict())


@router.get("/admin/api/models")
async def models(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _model_options(services)


@router.get("/admin/api/integrations/claude-onboarding")
async def claude_onboarding_status(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.claude_onboarding_status)


@router.post("/admin/api/integrations/claude-onboarding/complete")
async def complete_claude_onboarding(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.complete_claude_onboarding)


@router.get("/admin/api/integrations/claude-vscode")
async def claude_vscode_status(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.claude_vscode_status)


@router.get("/admin/api/integrations/vscode-chat")
async def vscode_chat_status(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.vscode_chat_status)


@router.post("/admin/api/integrations/vscode-chat/connect")
async def connect_vscode_chat(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.connect_vscode_chat)


@router.post("/admin/api/integrations/vscode-chat/disconnect")
async def disconnect_vscode_chat(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.disconnect_vscode_chat)


@router.post("/admin/api/integrations/vscode-chat/refresh")
async def refresh_vscode_chat(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.refresh_vscode_chat)


@router.post("/admin/api/integrations/claude-vscode/connect")
async def connect_claude_vscode(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.connect_claude_vscode)


@router.post("/admin/api/integrations/claude-vscode/refresh")
async def refresh_claude_vscode(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.refresh_claude_vscode)


@router.post("/admin/api/integrations/claude-vscode/disconnect")
async def disconnect_claude_vscode(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.disconnect_claude_vscode)


@router.get("/admin/api/integrations/dsh-desktop")
async def dsh_desktop_status(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.dsh_desktop_status)


@router.post("/admin/api/integrations/dsh-desktop/connect")
async def connect_dsh_desktop(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.connect_dsh_desktop)


@router.post("/admin/api/integrations/dsh-desktop/disconnect")
async def disconnect_dsh_desktop(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.disconnect_dsh_desktop)


@router.post("/admin/api/integrations/dsh-desktop/refresh")
async def refresh_dsh_desktop(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.refresh_dsh_desktop)


@router.get("/admin/api/integrations/claude-desktop")
async def claude_desktop_status(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.claude_desktop_status)


@router.post("/admin/api/integrations/claude-desktop/connect")
async def connect_claude_desktop(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.connect_claude_desktop)


@router.post("/admin/api/integrations/claude-desktop/disconnect")
async def disconnect_claude_desktop(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.disconnect_claude_desktop)


@router.post("/admin/api/integrations/claude-desktop/refresh")
async def refresh_claude_desktop(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.refresh_claude_desktop)


@router.get("/admin/api/integrations/jetbrains-acp")
async def jetbrains_acp_status(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.jetbrains_acp_status)


@router.post("/admin/api/integrations/jetbrains-acp/connect")
async def connect_jetbrains_acp(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.connect_jetbrains_acp)


@router.post("/admin/api/integrations/jetbrains-acp/disconnect")
async def disconnect_jetbrains_acp(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.disconnect_jetbrains_acp)


@router.post("/admin/api/integrations/jetbrains-acp/refresh")
async def refresh_jetbrains_acp(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.refresh_jetbrains_acp)


@router.get("/admin/api/integrations/codex")
async def codex_integration_status(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.codex_integration_status)


@router.post("/admin/api/integrations/codex/connect")
async def connect_codex(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.connect_codex)


@router.post("/admin/api/integrations/codex/refresh")
async def refresh_codex_integration(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.refresh_codex_integration)


@router.post("/admin/api/integrations/codex/disconnect")
async def disconnect_codex(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return await _integration_response(services.integrations.disconnect_codex)


async def _integration_response(
    operation: Callable[[], Awaitable[JsonObject]],
) -> JSONResponse:
    try:
        return _no_store(await operation())
    except ApplicationError as exc:
        return JSONResponse(
            {"detail": exc.message},
            status_code=exc.status_code,
            headers={"Cache-Control": "no-store"},
        )


@router.post("/admin/api/models/refresh")
async def refresh_models(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    result = await services.admin.refresh_models()
    return _model_options(services, refresh_result=result)


def _model_options(
    services: ApiServices,
    *,
    refresh_result: ProviderModelRefreshResult | None = None,
) -> JsonObject:
    from uni_claude.config.model_refs import parse_provider_type
    from uni_claude.config.paths import ecosystem_state_path
    from uni_claude.core.ecosystem_state import EcosystemStateStore

    catalog = read_model_catalog(services.requests)
    disabled_providers = set(
        EcosystemStateStore(ecosystem_state_path()).read().disabled_providers
    )
    visible_models = [
        model
        for model in catalog.models
        if parse_provider_type(model.provider_model_ref) not in disabled_providers
    ]
    failed_provider_ids = (
        refresh_result.failed_provider_ids if refresh_result is not None else ()
    )
    return {
        "models": [model.provider_model_ref for model in visible_models],
        "model_labels": {
            model.provider_model_ref: model.display_name for model in visible_models
        },
        "failed_providers": list(failed_provider_ids),
    }


def _filtered_values(values: Mapping[str, JsonValue]) -> JsonObject:
    return {key: value for key, value in values.items() if key in FIELD_BY_KEY}


async def _check_local_provider(
    provider_id: str, base_url: str, path: str
) -> JsonObject:
    clean_url = base_url.strip().rstrip("/")
    if not clean_url:
        return {
            "provider_id": provider_id,
            "status": "missing_url",
            "label": "Missing URL",
            "base_url": base_url,
            "probe_path": path,
            "latency_ms": None,
            "error_type": None,
        }

    url = f"{clean_url}{path}"
    started = perf_counter()
    try:
        async with httpx.AsyncClient(timeout=1.5) as client:
            response = await client.get(url)
        ok = 200 <= response.status_code < 300
        return {
            "provider_id": provider_id,
            "status": "reachable" if ok else "offline",
            "label": "Reachable" if ok else "Offline",
            "base_url": base_url,
            "status_code": response.status_code,
            "probe_path": path,
            "latency_ms": round((perf_counter() - started) * 1000, 2),
            "error_type": None if ok else "http_error",
        }
    except Exception as exc:
        logger.debug(
            "Admin local provider check failed: provider={} exc_type={}",
            provider_id,
            type(exc).__name__,
        )
        error_type, message = _local_provider_failure(exc)
        return {
            "provider_id": provider_id,
            "status": "offline",
            "label": "Offline",
            "base_url": base_url,
            "message": message,
            "probe_path": path,
            "latency_ms": round((perf_counter() - started) * 1000, 2),
            "error_type": error_type,
        }


def _local_provider_failure(exc: Exception) -> tuple[str, str]:
    if isinstance(exc, httpx.TimeoutException):
        return (
            "timeout",
            "The local provider availability check timed out. Check that its server is responsive and retry.",
        )
    if isinstance(exc, (httpx.ConnectError, httpx.ProxyError)):
        return "connection_error", _LOCAL_PROVIDER_CHECK_FAILURE_MESSAGE
    if isinstance(exc, (httpx.InvalidURL, httpx.UnsupportedProtocol)):
        return (
            "invalid_url",
            "Check the local provider's HTTP or HTTPS base URL and port.",
        )
    if isinstance(exc, httpx.RequestError):
        return (
            "transport_error",
            "The connection ended before the availability check completed. Retry and check the local server logs.",
        )
    return "unexpected_error", _LOCAL_PROVIDER_CHECK_FAILURE_MESSAGE


def _require_connected_account_provider(provider_id: str) -> None:
    descriptor = PROVIDER_CATALOG.get(provider_id)
    if (
        descriptor is None
        or descriptor.auth_kind is not ProviderAuthKind.CONNECTED_ACCOUNT
    ):
        raise HTTPException(
            status_code=404,
            detail="Provider does not support connected-account login.",
        )


@router.get("/admin/api/diagnostics/summary")
async def diagnostics_summary(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.diagnostics_summary())


@router.get("/admin/api/logs")
async def read_logs(
    request: Request,
    lines: int = 200,
    level: str | None = None,
    query: str | None = None,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(
        await services.admin.read_logs(lines=lines, level=level, query=query)
    )


@router.post("/admin/api/server/restart")
async def restart_server(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.request_server_restart())


@router.post("/admin/api/server/stop")
async def stop_server(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.request_server_stop())


@router.get("/admin/api/config/export")
async def export_config(
    request: Request,
    include_secrets: bool = False,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(
        await services.admin.export_config(include_secrets=include_secrets)
    )


@router.post("/admin/api/config/import")
async def import_config(
    payload: ConfigImportPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    filtered = {
        key: value for key, value in payload.values.items() if key in FIELD_BY_KEY
    }
    try:
        return _no_store(await services.admin.import_config(filtered))
    except ConfigConflictError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from None


@router.post("/admin/api/keys/smart-detect")
async def smart_detect_key(
    payload: SmartKeyDetectPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.smart_detect_key(payload.api_key))


@router.post("/admin/api/keys/smart-setup")
async def smart_key_setup(
    payload: SmartKeySetupPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(
        await services.admin.smart_key_setup(
            payload.api_key,
            provider_id=payload.provider_id,
            set_default_model=payload.set_default_model,
            enable_smart_routing=payload.enable_smart_routing,
            strategy=payload.strategy,
            assign_tier=payload.assign_tier,
            add_to_fallbacks=payload.add_to_fallbacks,
            cross_provider_failover=payload.cross_provider_failover,
            preemptive_headroom_pct=payload.preemptive_headroom_pct,
        )
    )


@router.get("/admin/api/routing/health")
async def routing_health(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.routing_health())


@router.post("/admin/api/routing/reset-health")
async def reset_routing_health(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.reset_routing_health())


@router.get("/admin/api/integrations/harnesses")
async def harness_integrations(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.harness_integrations())


@router.post("/admin/api/commands/execute")
async def execute_command_endpoint(
    payload: CommandExecutePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(
        await services.admin.execute_command(
            payload.command, interface=payload.interface
        )
    )


@router.get("/admin/api/quota")
async def get_quota_report(
    request: Request,
    sync: bool = False,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.quota_report(sync=sync))


@router.post("/admin/api/quota/sync")
async def sync_quota_report(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.quota_report(sync=True))


@router.get("/admin/api/ecosystem")
async def get_ecosystem_state(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.ecosystem_snapshot())


@router.post("/admin/api/ecosystem")
async def update_ecosystem_state(
    payload: EcosystemUpdatePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.update_ecosystem_preferences(payload.values))


@router.get("/admin/api/integrations/claude-commands")
async def claude_commands_status_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.claude_commands_info())


@router.post("/admin/api/integrations/claude-commands/install")
async def install_claude_commands_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.install_claude_commands())


@router.post("/admin/api/integrations/claude-commands/uninstall")
async def uninstall_claude_commands_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.uninstall_claude_commands())


@router.get("/admin/api/autostart")
async def get_autostart_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.autostart_info())


@router.post("/admin/api/autostart")
async def update_autostart_endpoint(
    payload: EcosystemUpdatePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.update_autostart(payload.values))


@router.post("/admin/api/autostart/launch")
async def launch_autostart_endpoint(
    payload: AutostartLaunchPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.launch_autostart(mode=payload.mode))


@router.get("/admin/api/cache/stats")
async def get_cache_stats_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.cache_stats())


@router.post("/admin/api/cache/configure")
async def configure_cache_endpoint(
    payload: EcosystemUpdatePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.configure_cache(payload.values))


@router.post("/admin/api/cache/clear")
async def clear_cache_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.clear_cache())


@router.get("/admin/api/routing/weights")
async def get_bandit_weights_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.bandit_config())


@router.post("/admin/api/routing/weights")
async def update_bandit_weights_endpoint(
    payload: EcosystemUpdatePayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.update_bandit_config(payload.values))


@router.get("/admin/api/routing/penalties")
async def get_routing_penalties_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.routing_penalties())


@router.get("/admin/api/quota/forecast")
async def get_quota_forecast_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.quota_forecast())


@router.get("/admin/api/free-tier")
async def get_free_tier_endpoint(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    return _no_store(await services.admin.free_tier_info())


@router.post("/admin/api/fusion")
async def run_fusion_endpoint(
    payload: FusionPayload,
    request: Request,
    services: ApiServices = Depends(get_services),
):
    require_loopback_admin(request)
    import asyncio
    import json
    import time
    import uuid

    from uni_claude.api.handlers.chat import ChatHandler
    from uni_claude.application.routing import ModelRouter
    from uni_claude.config.model_refs import parse_provider_type
    from uni_claude.config.paths import ecosystem_state_path
    from uni_claude.core.chat_completions.request import ChatRequest
    from uni_claude.core.diagnostics import redact_sensitive_error_text
    from uni_claude.core.ecosystem_state import EcosystemStateStore

    clean_prompt = payload.prompt.strip()
    if not clean_prompt:
        return _no_store({"ok": False, "error": "Enter a prompt to run Fusion."})

    overall_started = time.monotonic()
    disabled_providers = set(
        EcosystemStateStore(ecosystem_state_path()).read().disabled_providers
    )
    routing_health_data = await services.admin.routing_health()
    unhealthy_providers: set[str] = set()
    raw_keys = routing_health_data.get("keys")
    if isinstance(raw_keys, list):
        by_provider: dict[str, list[bool]] = {}
        for entry in raw_keys:
            if not isinstance(entry, dict):
                continue
            pid_val = entry.get("provider_id")
            if not isinstance(pid_val, str) or not pid_val:
                continue
            is_bad = bool(
                entry.get("paid_blocked")
                or entry.get("auth_quarantined")
                or entry.get("in_cooldown")
            )
            by_provider.setdefault(pid_val, []).append(not is_bad)
        for pid_val, healthy_flags in by_provider.items():
            if healthy_flags and not any(healthy_flags):
                unhealthy_providers.add(pid_val)

    local_providers = {"ollama", "lmstudio", "llamacpp"}

    lease = await services.requests.acquire()
    try:
        settings = lease.settings
        k = max(2, min(6, payload.max_models))

        def _is_provider_configured(pid: str) -> bool:
            if pid in local_providers:
                return True
            if pid in settings.providers and settings.providers[pid].api_keys:
                return True
            return any(cp.provider_id == pid for cp in settings.custom_providers)

        candidates: list[str] = []
        if payload.models:
            for raw_ref in payload.models:
                clean_ref = raw_ref.strip()
                if not clean_ref or clean_ref in candidates:
                    continue
                pid = parse_provider_type(clean_ref)
                if pid in disabled_providers or not _is_provider_configured(pid):
                    continue
                candidates.append(clean_ref)
                if len(candidates) >= 6:
                    break
        else:
            catalog = read_model_catalog(services.requests)
            raw_chain = routing_health_data.get("active_route_chain")
            chain_refs: list[str] = (
                [
                    ref
                    for entry in raw_chain
                    if isinstance(entry, dict)
                    and isinstance((ref := entry.get("ref")), str)
                ]
                if isinstance(raw_chain, list)
                else []
            )
            pool: list[str] = []
            for raw_ref in (
                *chain_refs,
                settings.model,
                *(fb.model for fb in settings.model_fallbacks or ()),
                settings.model_sonnet,
                settings.model_opus,
                settings.model_haiku,
                *(m.provider_model_ref for m in catalog.models),
            ):
                if isinstance(raw_ref, str):
                    clean_ref = raw_ref.strip()
                    if clean_ref and clean_ref not in pool:
                        pid = parse_provider_type(clean_ref)
                        if pid not in disabled_providers and _is_provider_configured(pid):
                            pool.append(clean_ref)

            healthy_pool = [
                m for m in pool if parse_provider_type(m) not in unhealthy_providers
            ]
            degraded_pool = [
                m for m in pool if parse_provider_type(m) in unhealthy_providers
            ]
            ordered_pool = [*healthy_pool, *degraded_pool]

            seen_providers: set[str] = set()
            for model_ref in ordered_pool:
                pid = parse_provider_type(model_ref)
                if pid not in seen_providers:
                    seen_providers.add(pid)
                    candidates.append(model_ref)
                    if len(candidates) >= k:
                        break
            if len(candidates) < k:
                for model_ref in ordered_pool:
                    if model_ref not in candidates:
                        candidates.append(model_ref)
                        if len(candidates) >= k:
                            break

        if not candidates:
            return _no_store(
                {
                    "ok": False,
                    "error": "No enabled, configured API-key models available for Fusion.",
                    "drafts": [],
                }
            )

        isolated_settings = settings.model_copy(
            update={"model_fallbacks": (), "smart_max_failover_hops": 1}
        )

        async def _call_model(
            model_ref: str,
            text_prompt: str,
            *,
            isolated: bool = True,
        ) -> JsonObject:
            started = time.monotonic()
            pid = parse_provider_type(model_ref)
            active_settings = isolated_settings if isolated else settings
            try:
                req = ChatRequest.model_validate(
                    {
                        "model": model_ref,
                        "messages": [{"role": "user", "content": text_prompt}],
                        "stream": False,
                    }
                )
                handler = ChatHandler(
                    active_settings,
                    lambda p, kn: lease.resolve_provider(p, kn),
                    generation_id=lease.generation_id,
                    model_router=ModelRouter(active_settings),
                )
                resp = await asyncio.wait_for(
                    handler.create(req, request_id=f"fusion_{uuid.uuid4().hex[:12]}"),
                    timeout=45.0,
                )
                content = ""
                err_msg: str | None = None
                if isinstance(resp, JSONResponse):
                    parsed: object = json.loads(bytes(resp.body).decode("utf-8"))
                    if resp.status_code >= 400:
                        if isinstance(parsed, dict):
                            err_obj = parsed.get("error")
                            if isinstance(err_obj, dict) and isinstance(
                                err_obj.get("message"), str
                            ):
                                err_msg = redact_sensitive_error_text(
                                    err_obj["message"]
                                )
                        if not err_msg:
                            err_msg = f"HTTP {resp.status_code}"
                    elif isinstance(parsed, dict):
                        choices = parsed.get("choices")
                        if (
                            isinstance(choices, list)
                            and choices
                            and isinstance(choices[0], dict)
                        ):
                            msg = choices[0].get("message")
                            if isinstance(msg, dict) and isinstance(
                                msg.get("content"), str
                            ):
                                content = msg["content"]
                elapsed_ms = round((time.monotonic() - started) * 1000.0, 1)
                ok = bool(content.strip()) and err_msg is None
                return {
                    "model": model_ref,
                    "provider": pid,
                    "provider_id": pid,
                    "ok": ok,
                    "latency_ms": elapsed_ms,
                    "text": content,
                    "error": err_msg if err_msg is not None else (None if ok else "Empty response"),
                }
            except Exception as exc:
                elapsed_ms = round((time.monotonic() - started) * 1000.0, 1)
                return {
                    "model": model_ref,
                    "provider": pid,
                    "provider_id": pid,
                    "ok": False,
                    "latency_ms": elapsed_ms,
                    "text": "",
                    "error": redact_sensitive_error_text(str(exc)) or type(exc).__name__,
                }

        drafts: list[JsonValue] = list(
            await asyncio.gather(
                *(_call_model(m, clean_prompt, isolated=True) for m in candidates)
            )
        )
        good_drafts = [
            d
            for d in drafts
            if isinstance(d, dict)
            and d.get("ok") is True
            and str(d.get("text", "")).strip()
        ]
        synthesized = ""
        judge_model = str(good_drafts[0]["model"]) if good_drafts else candidates[0]
        requested_judge = (payload.judge_model or "").strip()
        if requested_judge and parse_provider_type(requested_judge) not in disabled_providers:
            judge_model = requested_judge

        if len(good_drafts) >= 2:
            joined = "\n\n".join(
                f"--- Draft {idx} ({d['model']}) ---\n{d['text']}"
                for idx, d in enumerate(good_drafts, start=1)
            )
            judge_prompt = (
                "Synthesize the single most accurate, concise, complete final answer to the user's prompt "
                "using the drafts below. Combine the strongest points, resolve any contradictions, and output only the final answer.\n\n"
                f"User prompt:\n{clean_prompt}\n\n{joined}"
            )
            judge_res = await _call_model(judge_model, judge_prompt, isolated=False)
            synthesized = (
                str(judge_res["text"])
                if judge_res.get("ok") is True and str(judge_res.get("text", "")).strip()
                else str(good_drafts[0]["text"])
            )
        elif len(good_drafts) == 1:
            synthesized = str(good_drafts[0]["text"])
            judge_model = str(good_drafts[0]["model"])

        total_latency_ms = round((time.monotonic() - overall_started) * 1000.0, 1)
        return _no_store(
            {
                "ok": bool(good_drafts),
                "error": (
                    None
                    if good_drafts
                    else "All panel models failed to respond. Check provider keys or try different models."
                ),
                "judge": judge_model,
                "judge_model": judge_model,
                "panel_count": len(candidates),
                "succeeded_count": len(good_drafts),
                "total_latency_ms": total_latency_ms,
                "synthesized": synthesized,
                "drafts": drafts,
            }
        )
    finally:
        await lease.release()


@router.get("/admin/api/integrations/cursor")
async def cursor_integration_status(request: Request):
    from uni_claude.harnesses.extra_integrations import cursor_status

    require_loopback_admin(request)
    return _no_store(cursor_status())


@router.post("/admin/api/integrations/cursor/connect")
async def connect_cursor_integration(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    from uni_claude.harnesses.extra_integrations import connect_cursor

    require_loopback_admin(request)
    status = await services.admin.admin_status()
    raw_port = status.get("port")
    port = int(raw_port) if isinstance(raw_port, int) else 8082
    return _no_store(connect_cursor(port=port))


@router.post("/admin/api/integrations/cursor/disconnect")
async def disconnect_cursor_integration(request: Request):
    from uni_claude.harnesses.extra_integrations import disconnect_cursor

    require_loopback_admin(request)
    return _no_store(disconnect_cursor())


@router.post("/admin/api/integrations/cursor/refresh")
async def refresh_cursor_integration(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    from uni_claude.harnesses.extra_integrations import connect_cursor, cursor_status

    require_loopback_admin(request)
    cur = cursor_status()
    if cur.get("connected") is True:
        status = await services.admin.admin_status()
        raw_port = status.get("port")
        port = int(raw_port) if isinstance(raw_port, int) else 8082
        return _no_store(connect_cursor(port=port))
    return _no_store(cur)


@router.get("/admin/api/integrations/windsurf")
async def windsurf_integration_status(request: Request):
    from uni_claude.harnesses.extra_integrations import windsurf_status

    require_loopback_admin(request)
    return _no_store(windsurf_status())


@router.post("/admin/api/integrations/windsurf/connect")
async def connect_windsurf_integration(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    from uni_claude.harnesses.extra_integrations import connect_windsurf

    require_loopback_admin(request)
    status = await services.admin.admin_status()
    raw_port = status.get("port")
    port = int(raw_port) if isinstance(raw_port, int) else 8082
    return _no_store(connect_windsurf(port=port))


@router.post("/admin/api/integrations/windsurf/disconnect")
async def disconnect_windsurf_integration(request: Request):
    from uni_claude.harnesses.extra_integrations import disconnect_windsurf

    require_loopback_admin(request)
    return _no_store(disconnect_windsurf())


@router.post("/admin/api/integrations/windsurf/refresh")
async def refresh_windsurf_integration(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    from uni_claude.harnesses.extra_integrations import (
        connect_windsurf,
        windsurf_status,
    )

    require_loopback_admin(request)
    cur = windsurf_status()
    if cur.get("connected") is True:
        status = await services.admin.admin_status()
        raw_port = status.get("port")
        port = int(raw_port) if isinstance(raw_port, int) else 8082
        return _no_store(connect_windsurf(port=port))
    return _no_store(cur)


@router.get("/admin/api/integrations/continue")
async def continue_integration_status(request: Request):
    from uni_claude.harnesses.extra_integrations import continue_status

    require_loopback_admin(request)
    return _no_store(continue_status())


@router.post("/admin/api/integrations/continue/connect")
async def connect_continue_integration(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    from uni_claude.harnesses.extra_integrations import connect_continue

    require_loopback_admin(request)
    status = await services.admin.admin_status()
    raw_port = status.get("port")
    port = int(raw_port) if isinstance(raw_port, int) else 8082
    raw_model = status.get("model")
    model = raw_model if isinstance(raw_model, str) else "auto"
    return _no_store(connect_continue(port=port, default_model=model))


@router.post("/admin/api/integrations/continue/disconnect")
async def disconnect_continue_integration(request: Request):
    from uni_claude.harnesses.extra_integrations import disconnect_continue

    require_loopback_admin(request)
    return _no_store(disconnect_continue())


@router.post("/admin/api/integrations/continue/refresh")
async def refresh_continue_integration(
    request: Request,
    services: ApiServices = Depends(get_services),
):
    from uni_claude.harnesses.extra_integrations import (
        connect_continue,
        continue_status,
    )

    require_loopback_admin(request)
    cur = continue_status()
    if cur.get("connected") is True:
        status = await services.admin.admin_status()
        raw_port = status.get("port")
        port = int(raw_port) if isinstance(raw_port, int) else 8082
        raw_model = status.get("model")
        model = raw_model if isinstance(raw_model, str) else "auto"
        return _no_store(connect_continue(port=port, default_model=model))
    return _no_store(cur)


@router.get("/admin/api/integrations/antigravity")
async def antigravity_integration_status(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(
        services.integrations.antigravity_desktop_status
    )


@router.post("/admin/api/integrations/antigravity/connect")
async def connect_antigravity_integration(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(
        services.integrations.connect_antigravity_desktop
    )


@router.post("/admin/api/integrations/antigravity/disconnect")
async def disconnect_antigravity_integration(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(
        services.integrations.disconnect_antigravity_desktop
    )


@router.post("/admin/api/integrations/antigravity/refresh")
async def refresh_antigravity_integration(
    request: Request, services: ApiServices = Depends(get_services)
):
    require_loopback_admin(request)
    return await _integration_response(
        services.integrations.refresh_antigravity_desktop
    )


def _no_store(payload: JsonValue) -> JSONResponse:
    return JSONResponse(payload, headers={"Cache-Control": "no-store"})

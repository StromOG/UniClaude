"""Single owner for application startup, shutdown, and runtime operations."""

import asyncio
import contextlib
import inspect
import logging
import os
import time
import uuid
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import replace
from datetime import UTC, datetime
from functools import partial
from pathlib import Path

from loguru import logger
from pydantic import SecretStr

from uni_claude.application.code_sessions import CodeService
from uni_claude.application.connected_accounts import (
    ConnectedAccountLoginMode,
    ConnectedAccountPort,
    ConnectedAccountStatus,
)
from uni_claude.application.ecosystem_commands import (
    CommandBackendPort,
    execute_ecosystem_command,
)
from uni_claude.application.errors import (
    ApplicationUnavailableError,
)
from uni_claude.application.mcp_server import handle_mcp_request
from uni_claude.application.model_catalog import read_model_catalog
from uni_claude.application.model_metadata import (
    ProviderModelInfo,
    ProviderModelRefreshResult,
)
from uni_claude.application.ports import StopResult
from uni_claude.application.routing import ModelRouter
from uni_claude.cli.autostart import (
    autostart_status,
    ensure_shims_on_path,
    remove_shims_from_path,
    set_login_autostart,
    spawn_silent_background_server,
    sync_targeted_shims,
)
from uni_claude.config.admin.custom_providers import CustomProviderMutation
from uni_claude.config.admin.persistence import (
    PreparedAdminUpdate,
)
from uni_claude.config.admin.state import ConfigInputValue, ValueState
from uni_claude.config.admin.status import provider_config_status
from uni_claude.config.admin.values import is_locked_source
from uni_claude.config.free_tier_directory import free_tier_summary
from uni_claude.config.loader import clear_settings_cache
from uni_claude.config.model_refs import parse_provider_type
from uni_claude.config.paths import (
    ecosystem_state_path,
    managed_env_path,
    quota_usage_path,
    server_log_path,
    uc_database_path,
)
from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.config.server_urls import local_admin_url, local_proxy_root_url
from uni_claude.config.settings import Settings
from uni_claude.config.smart_key_setup import (
    detect_api_key_candidates,
    recommended_model_for_provider,
)
from uni_claude.core.async_rwlock import AsyncReadWriteLock
from uni_claude.core.async_tasks import run_sync_owned
from uni_claude.core.bandit_routing import global_bandit_store, score_candidate
from uni_claude.core.diagnostics import redact_sensitive_error_text
from uni_claude.core.ecosystem_state import (
    BackgroundMode,
    EcosystemState,
    EcosystemStateStore,
    RoutingProfile,
)
from uni_claude.core.json_types import JsonObject, JsonValue, load_json_value
from uni_claude.core.quota_forecast import compute_provider_forecast
from uni_claude.core.quota_tracker import global_quota_tracker
from uni_claude.core.response_cache import global_response_cache
from uni_claude.core.smart_routing import (
    SmartRoutingStrategy,
    global_key_health_tracker,
    model_quality_score,
)
from uni_claude.core.version import package_version
from uni_claude.harnesses.claude_commands import (
    claude_commands_status,
    install_claude_commands_and_mcp,
    uninstall_claude_commands_and_mcp,
)
from uni_claude.messaging.voice import Transcriber
from uni_claude.providers.credential_validation import (
    CredentialStatus,
    CredentialSubmission,
    check_credentials,
)
from uni_claude.providers.quota_sync import sync_provider_quotas
from uni_claude.runtime.diagnostics import harness_report

from .configuration import ConfigurationService
from .folder_picker import NativeFolderPicker
from .integration_service import IntegrationService
from .lifecycle import best_effort
from .messaging_service import MessagingService
from .provider_manager import ProviderRuntimeManager
from .retired_chat import remove_retired_chat_history
from .sqlite_database import SQLiteDatabase

RestartCallback = Callable[[], None]


_PROVIDER_CHECK_FAILURE_MESSAGE = (
    "Could not refresh this provider's models. Verify its configuration and access."
)


def startup_failure_message(settings: Settings, exc: Exception) -> str:
    """Return the existing concise ASGI startup failure message."""
    if isinstance(exc, ApplicationUnavailableError):
        return exc.message.strip() or "Server startup failed."
    if settings.log_api_error_tracebacks:
        return f"{type(exc).__name__}: {exc}"
    return f"Server startup failed: exc_type={type(exc).__name__}"


async def _await_owned_task[T](
    task: asyncio.Task[T],
    *,
    cancel_on_interrupt: Callable[[], bool] | None = None,
) -> T:
    """Keep ownership until a task settles, then propagate caller cancellation."""
    cancellation: asyncio.CancelledError | None = None
    while not task.done():
        try:
            # wait never cancels the owned task or logs its exception on interruption.
            await asyncio.wait({task})
        except asyncio.CancelledError as exc:
            if cancellation is None:
                cancellation = exc
                if cancel_on_interrupt is not None and cancel_on_interrupt():
                    task.cancel()
    try:
        result = task.result()
    except BaseException as exc:
        if cancellation is not None:
            if not isinstance(exc, asyncio.CancelledError):
                logger.warning(
                    "Cancelled runtime operation failed: exc_type={}",
                    type(exc).__name__,
                )
            raise cancellation from exc
        raise
    if cancellation is not None:
        raise cancellation
    return result


class ApplicationRuntime:
    """Own every process-lifetime resource used by one server instance."""

    def __init__(
        self,
        provider_manager: ProviderRuntimeManager,
        *,
        configuration: ConfigurationService,
        transcriber: Transcriber | None,
        code_service: CodeService | None = None,
        database: SQLiteDatabase | None = None,
        transcriber_factory: Callable[[Settings], Awaitable[Transcriber | None]]
        | None = None,
        restart_callback: RestartCallback | None = None,
        stop_callback: RestartCallback | None = None,
        connected_accounts: Mapping[str, ConnectedAccountPort] | None = None,
    ) -> None:
        self.provider_manager = provider_manager
        self._configuration = configuration
        self._code_service = code_service
        self._database = database
        self._folder_picker = NativeFolderPicker()
        self._restart_callback = restart_callback
        self._stop_callback = stop_callback
        self._started_monotonic = time.monotonic()
        self._started_at = datetime.now(UTC).isoformat()
        self._connected_accounts = dict(connected_accounts or {})
        self._connected_account_revisions = {
            provider_id: manager.status().revision
            for provider_id, manager in self._connected_accounts.items()
        }
        self._config_lock = asyncio.Lock()
        self._config_publication = AsyncReadWriteLock()
        self._pending_fields: list[str] = []
        self._started = False
        self._instance_id = uuid.uuid4().hex
        self._draining = False
        self._closed = False
        self._provider_manager_closed = False
        self._connected_accounts_closed = False
        self._lifecycle_lock = asyncio.Lock()
        self._startup_tasks: list[asyncio.Task[None]] = []
        self._http_ready = asyncio.Event()
        self._integrations = IntegrationService(
            provider_manager,
            config_publication=self._config_publication,
            is_draining=lambda: self._draining,
            has_pending_restart=lambda: bool(self._pending_fields),
        )
        self._messaging = MessagingService(
            settings=provider_manager.current_settings,
            database=database,
            http_ready=self._http_ready,
            is_draining=lambda: self._draining,
            transcriber=transcriber,
            transcriber_factory=transcriber_factory,
            uni_command_executor=self._execute_bot_command,
        )

    async def _execute_bot_command(self, text: str, interface: str) -> str:
        res = await self.execute_command(text, interface=interface)
        return str(res.get("markdown", ""))

    @property
    def integrations(self) -> IntegrationService:
        return self._integrations

    @property
    def instance_id(self) -> str:
        """Identity shared by this runtime's status responses and logs."""
        return self._instance_id

    @property
    def settings(self) -> Settings:
        return self.provider_manager.current_settings()

    @property
    def is_closed(self) -> bool:
        """Whether this runtime released its complete ownership graph."""
        return self._closed

    def set_stop_callback(self, callback: RestartCallback | None) -> None:
        """Attach the supervisor stop callback after ASGI app construction."""
        self._stop_callback = callback

    async def start(self) -> None:
        try:
            async with self._lifecycle_lock:
                if self._draining:
                    raise ApplicationUnavailableError(
                        "Application runtime is shutting down."
                    )
                if self._started:
                    return
                logger.bind(
                    event="server.starting",
                    instance_id=self.instance_id,
                    uc_version=package_version(),
                ).info("Starting Uni-Claude...")
                await _await_owned_task(
                    asyncio.create_task(self._configuration.initialize())
                )
                global_quota_tracker().bind_path(quota_usage_path())
                if self._draining:
                    raise ApplicationUnavailableError(
                        "Application runtime is shutting down."
                    )
                self.provider_manager.start_model_list_refresh()
                self.provider_manager.set_catalog_changed_callback(
                    self._integrations.catalog_changed
                )
                await self._integrations.start()
                self._startup_tasks.append(
                    asyncio.create_task(
                        run_sync_owned(remove_retired_chat_history),
                        name="uc-retired-chat-cleanup",
                    )
                )
                self._messaging.start()
                if self._code_service is not None:
                    self._startup_tasks.append(
                        asyncio.create_task(
                            self._code_service.start(), name="uc-code-startup"
                        )
                    )
                self._started = True
        except asyncio.CancelledError:
            await self.close()
            raise
        except Exception as exc:
            logger.error(
                "Startup failed:\n{}", startup_failure_message(self.settings, exc)
            )
            await self.close()
            raise

    def http_started(self) -> None:
        """Called by the server after lifespan and socket adoption, not at reservation."""
        if self._draining or self._http_ready.is_set():
            return
        self._http_ready.set()
        logging.getLogger("uvicorn.error").info(
            "Admin UI: %s (local-only)", local_admin_url(self.settings)
        )

    def begin_shutdown(self) -> None:
        """Finish indefinite observer responses before the server drains HTTP."""
        self._draining = True
        self.provider_manager.set_catalog_changed_callback(None)
        self.provider_manager.begin_shutdown()
        self._folder_picker.begin_shutdown()
        if self._code_service is not None:
            self._code_service.begin_shutdown()

    async def close(self) -> bool:
        self.begin_shutdown()
        async with self._lifecycle_lock:
            if self._closed:
                return True
            logger.info("Shutdown requested, cleaning up...")
            self._integrations.cancel_background_tasks()
            self._messaging.cancel_background_tasks()
            for task in self._startup_tasks:
                if not task.done():
                    task.cancel()
            await self._integrations.wait_background_tasks()
            await self._messaging.wait_background_tasks()
            results = await asyncio.gather(*self._startup_tasks, return_exceptions=True)
            for result in results:
                if isinstance(result, Exception):
                    logger.warning(
                        "Background initialization ended with exc_type={}",
                        type(result).__name__,
                    )
            self._startup_tasks.clear()
            global_quota_tracker().flush()
            async with self._config_lock, self._config_publication.write():
                self._closed = await self._close_owned_resources()
            if self._closed:
                self._started = False
                logger.info("Server shut down cleanly")
            else:
                logger.warning(
                    "Server shutdown incomplete; owned resources remain for retry"
                )
            return self._closed

    async def pick_folder(self, initial_path: str | None) -> str | None:
        return await self._folder_picker.pick_folder(initial_path)

    async def apply_admin_config(
        self,
        updates: Mapping[str, ConfigInputValue],
        custom_provider: CustomProviderMutation | None = None,
    ) -> JsonObject:
        """Apply one validated config update without splitting runtime ownership."""
        caller = asyncio.current_task()
        assert caller is not None
        initial_cancellations = caller.cancelling()
        async with self._config_lock:
            if self._draining:
                raise ApplicationUnavailableError(
                    "Configuration runtime is shutting down."
                )
            prepared = await self._configuration.prepare(
                updates, self.settings, custom_provider
            )
            if not prepared.valid:
                return prepared.applied_response() | {"credential_checks": []}
            assert prepared.settings is not None

            checks = await check_credentials(
                prepared.settings, prepared.credential_submissions
            )
            check_response: list[JsonObject] = []
            for check in checks:
                entry: JsonObject = {
                    "key": check.key,
                    "index": check.index,
                    "status": check.status.value,
                    "message": check.message,
                }
                if check.provider_id is not None:
                    entry["provider_id"] = check.provider_id
                check_response.append(entry)
            rejected = [
                check for check in checks if check.status == CredentialStatus.REJECTED
            ]
            if rejected:
                return prepared.validation_response() | {
                    "applied": False,
                    "valid": False,
                    "errors": [
                        f"{check.key} Key {check.index + 1}: {check.message}"
                        for check in rejected
                    ],
                    "pending_fields": [],
                    "credential_checks": check_response,
                }

            persistence_started = False

            async def commit() -> JsonObject:
                nonlocal persistence_started
                # The caller's cancellation wakeup may run after finalization starts.
                if caller.cancelling() > initial_cancellations:
                    raise asyncio.CancelledError
                persistence_started = True
                return await self._commit_admin_update(prepared)

            finalization = asyncio.create_task(
                self._finalize_admin_update(prepared, check_response, commit)
            )
            return await _await_owned_task(
                finalization,
                cancel_on_interrupt=lambda: not persistence_started,
            )

    async def _finalize_admin_update(
        self,
        prepared: PreparedAdminUpdate,
        check_response: list[JsonObject],
        commit: Callable[[], Awaitable[JsonObject]],
    ) -> JsonObject:
        assert prepared.settings is not None
        async with self._config_publication.write():
            if prepared.pending_fields:
                result = await commit()
            else:
                result: JsonObject = {}

                async def publish_commit() -> None:
                    result.update(await commit())

                await self.provider_manager.replace(
                    prepared.settings,
                    commit=publish_commit,
                    reason="admin_apply",
                )
            self._pending_fields = list(prepared.pending_fields)
            automatic = bool(prepared.pending_fields and self._signal_restart())
            if automatic:
                self._pending_fields = []
            result["restart"] = self._restart_metadata(
                prepared.pending_fields,
                prepared.settings,
                automatic=automatic,
            )
            result["credential_checks"] = check_response
            return result

    async def admin_config(self) -> JsonObject:
        return await self._configuration.admin_config()

    async def admin_values(self) -> ValueState:
        return await self._configuration.admin_values()

    async def admin_status(self) -> JsonObject:
        values = await self.admin_values()
        settings = self.settings
        return {
            "status": "stopping" if self._draining else "running",
            "instance_id": self._instance_id,
            "startup": {
                **self.provider_manager.catalog_status(),
                "code": self._code_service.storage_status()
                if self._code_service
                else {"state": "disabled"},
                "messaging": self._messaging.snapshot(),
                "integrations": self._integrations.snapshot(),
            },
            "host": settings.host,
            "port": settings.port,
            "model": settings.model,
            "provider": parse_provider_type(settings.model),
            "pending_fields": list(self._pending_fields),
            "provider_status": provider_config_status(values),
            "cached_models": {
                provider_id: sorted(model_ids)
                for provider_id, model_ids in self.provider_manager.cached_model_ids().items()
            },
        }

    async def test_provider(self, provider_id: str) -> JsonObject:
        result = await self.provider_manager.refresh_provider(provider_id)
        if result.failed_provider_ids:
            return {
                "provider_id": provider_id,
                "ok": False,
                "message": result.failure_messages.get(
                    provider_id, _PROVIDER_CHECK_FAILURE_MESSAGE
                ),
            }
        return {
            "provider_id": provider_id,
            "ok": True,
            "models": sorted(
                self.provider_manager.cached_model_ids().get(provider_id, ())
            ),
        }

    async def refresh_models(self) -> ProviderModelRefreshResult:
        return await self.provider_manager.refresh_model_list_cache()

    async def connected_account_status(
        self, provider_id: str
    ) -> ConnectedAccountStatus:
        """Return safe account state and synchronize model availability."""

        manager = self._connected_account(provider_id)
        status = manager.status()
        previous_revision = self._connected_account_revisions.get(provider_id)
        if status.revision != previous_revision:
            await self.provider_manager.connected_provider_changed(
                provider_id, connected=status.connected
            )
            self._connected_account_revisions[provider_id] = status.revision
        model_count = len(self.provider_manager.cached_model_ids().get(provider_id, ()))
        return replace(status, model_count=model_count)

    async def start_connected_account_login(
        self,
        provider_id: str,
        mode: ConnectedAccountLoginMode,
    ) -> ConnectedAccountStatus:
        """Start one provider-owned interactive login."""

        return await self._connected_account(provider_id).start_login(mode)

    async def cancel_connected_account_login(
        self, provider_id: str
    ) -> ConnectedAccountStatus:
        """Cancel one pending provider login."""

        return await self._connected_account(provider_id).cancel_login()

    async def disconnect_connected_account(
        self, provider_id: str
    ) -> ConnectedAccountStatus:
        """Disconnect an account and evict only that provider's models."""

        status = await self._connected_account(provider_id).disconnect()
        await self.provider_manager.connected_provider_changed(
            provider_id, connected=False
        )
        self._connected_account_revisions[provider_id] = status.revision
        return status

    def _signal_restart(self) -> bool:
        """Invoke a synchronous signal; failure leaves the saved change pending."""
        callback = self._restart_callback
        if callback is None:
            return False
        try:
            result = callback()
            # Enforce the contract for dynamically supplied callbacks as well.
            # Never execute an async callback that could await runtime.close().
            if inspect.iscoroutine(result):
                result.close()
            if result is not None:
                raise TypeError(
                    "Restart callback must signal synchronously and return None."
                )
        except Exception as exc:
            logger.warning(
                "Config saved but restart signal failed: exc_type={}",
                type(exc).__name__,
            )
            return False
        return True

    async def stop_all(self) -> StopResult | None:
        return await self._messaging.stop_all()

    async def _commit_admin_update(
        self,
        prepared: PreparedAdminUpdate,
    ) -> JsonObject:
        result = await self._configuration.commit(prepared)
        clear_settings_cache()
        return result

    def _restart_metadata(
        self,
        fields: tuple[str, ...],
        settings: Settings,
        *,
        automatic: bool,
    ) -> JsonObject:
        result: JsonObject = {
            "required": bool(fields),
            "automatic": automatic,
            "admin_url": local_admin_url(settings) if automatic else None,
            "fields": list(fields),
        }
        if automatic:
            result["instance_id"] = self._instance_id
        return result

    async def _close_owned_resources(self) -> bool:
        if not await best_effort("folder_picker.close", self._folder_picker.close()):
            return False
        if not await self._messaging.close_delivery():
            return False
        verbose = self.settings.log_api_error_tracebacks
        if self._code_service is not None and not await best_effort(
            "code_service.close",
            self._code_service.close(),
            log_verbose_errors=verbose,
        ):
            return False
        if self._database is not None and not await best_effort(
            "database.close", self._database.close()
        ):
            return False
        if not await self._messaging.close_transcriber():
            return False
        if not self._provider_manager_closed:
            self._provider_manager_closed = await best_effort(
                "provider_manager.close",
                self.provider_manager.close(),
                log_verbose_errors=verbose,
            )
            if not self._provider_manager_closed:
                return False
        if self._connected_accounts_closed:
            return True
        results = await asyncio.gather(
            *(
                best_effort(
                    f"connected_account.{provider_id}.close",
                    manager.close(),
                    log_verbose_errors=verbose,
                )
                for provider_id, manager in self._connected_accounts.items()
            )
        )
        self._connected_accounts_closed = all(results)
        return self._connected_accounts_closed

    def _connected_account(self, provider_id: str) -> ConnectedAccountPort:
        manager = self._connected_accounts.get(provider_id)
        if manager is None:
            raise ApplicationUnavailableError(
                f"Provider {provider_id!r} does not support connected-account login."
            )
        return manager

    async def diagnostics_summary(self) -> JsonObject:
        """Return safe runtime metrics, provider health, and storage paths."""
        values = await self.admin_values()
        settings = self.settings
        providers = provider_config_status(values)
        configured_count = sum(
            1 for entry in providers if entry.get("status") == "configured"
        )
        provider_diag = self.provider_manager.diagnostics_snapshot()
        return {
            "version": package_version(),
            "instance_id": self._instance_id,
            "status": "stopping" if self._draining else "running",
            "pid": os.getpid(),
            "started_at": self._started_at,
            "uptime_seconds": round(
                max(0.0, time.monotonic() - self._started_monotonic), 1
            ),
            "host": settings.host,
            "port": settings.port,
            "admin_url": local_admin_url(settings),
            "model": settings.model,
            "provider": parse_provider_type(settings.model),
            "providers_total": len(providers),
            "providers_configured": configured_count,
            "custom_providers": len(settings.custom_providers),
            "pending_fields": list(self._pending_fields),
            "messaging": self._messaging.snapshot(),
            "code": (
                self._code_service.storage_status()
                if self._code_service
                else {"state": "disabled"}
            ),
            "paths": {
                "config": str(managed_env_path()),
                "database": str(uc_database_path()),
                "log": str(server_log_path()),
            },
            **provider_diag,
        }

    async def read_logs(
        self,
        *,
        lines: int = 200,
        level: str | None = None,
        query: str | None = None,
    ) -> JsonObject:
        """Read and redact recent structured server log entries."""
        bounded_lines = max(1, min(1000, lines))
        normalized_level = level.strip().upper() if level and level.strip() else None
        normalized_query = query.strip().casefold() if query and query.strip() else None
        log_path = Path(os.getenv("LOG_FILE", server_log_path()))
        return await run_sync_owned(
            partial(
                _read_log_tail,
                log_path,
                bounded_lines,
                normalized_level,
                normalized_query,
            )
        )

    async def request_server_restart(self) -> JsonObject:
        """Schedule a graceful supervisor restart after this response flushes."""
        if self._restart_callback is None:
            return {
                "accepted": False,
                "message": "Server supervisor is not attached to this runtime.",
            }
        loop = asyncio.get_running_loop()
        loop.call_soon(self._signal_restart)
        return {
            "accepted": True,
            "instance_id": self._instance_id,
            "admin_url": local_admin_url(self.settings),
        }

    async def request_server_stop(self) -> JsonObject:
        """Close UniClaude windows and schedule a graceful supervisor stop."""
        _close_studio_windows()
        if self._stop_callback is None:
            return {
                "accepted": False,
                "message": "Server supervisor stop control is not attached to this runtime.",
            }
        loop = asyncio.get_running_loop()
        loop.call_soon(self._stop_callback)
        return {
            "accepted": True,
            "instance_id": self._instance_id,
        }

    async def export_config(self, *, include_secrets: bool = False) -> JsonObject:
        return await self._configuration.export_config(include_secrets=include_secrets)

    async def import_config(self, values: Mapping[str, str]) -> JsonObject:
        updates: dict[str, ConfigInputValue] = dict(values)
        return await self.apply_admin_config(updates)

    async def smart_detect_key(self, raw_key: str) -> JsonObject:
        """Identify plausible provider(s) from one pasted API key without saving it."""
        detection = detect_api_key_candidates(raw_key)
        candidates: list[JsonValue] = [
            {
                "provider_id": match.provider_id,
                "display_name": match.display_name,
                "confidence": match.confidence,
                "reason": match.reason,
            }
            for match in detection.candidates
        ]
        return {
            "recognized": detection.primary is not None,
            "ambiguous": detection.ambiguous,
            "masked_preview": detection.masked_preview,
            "provider_id": detection.primary.provider_id if detection.primary else None,
            "display_name": detection.primary.display_name
            if detection.primary
            else None,
            "confidence": detection.primary.confidence if detection.primary else 0.0,
            "candidates": candidates,
        }

    async def _pick_provider_for_key(
        self,
        *,
        cleaned_key: str,
        requested_provider_id: str | None,
        candidates: tuple[tuple[str, str, float], ...],
    ) -> tuple[str | None, bool, str | None]:
        if requested_provider_id is not None:
            descriptor = PROVIDER_CATALOG.get(requested_provider_id)
            if descriptor is None or descriptor.credential_env is None:
                return (
                    None,
                    False,
                    f"Unknown or unsupported key provider: {requested_provider_id}",
                )
            return requested_provider_id, False, None
        if not candidates:
            return (
                None,
                False,
                "Could not identify the API key format automatically. Choose the provider manually.",
            )
        if len(candidates) == 1:
            return candidates[0][0], False, None

        # Disambiguate generic keys (such as bare `sk-...`) against top candidates.
        probe_list = candidates[:4]
        probe_results: list[tuple[str, CredentialStatus]] = []
        for pid, _name, _conf in probe_list:
            desc = PROVIDER_CATALOG.get(pid)
            if desc is None or desc.credential_env is None:
                continue
            temp_settings = self.settings
            submission = CredentialSubmission(
                key=desc.credential_env,
                credentials=(SecretStr(cleaned_key),),
            )
            checks = await check_credentials(temp_settings, (submission,))
            status = checks[0].status if checks else CredentialStatus.UNVERIFIED
            probe_results.append((pid, status))
            if status == CredentialStatus.VERIFIED:
                return pid, True, None

        non_rejected = [
            pid for pid, status in probe_results if status != CredentialStatus.REJECTED
        ]
        if non_rejected:
            return non_rejected[0], False, None
        if probe_results:
            return (
                None,
                False,
                "Key was rejected by every matching provider endpoint.",
            )
        return candidates[0][0], False, None

    async def smart_key_setup(
        self,
        raw_key: str,
        *,
        provider_id: str | None = None,
        set_default_model: bool = False,
        enable_smart_routing: bool = True,
        strategy: str | None = None,
        assign_tier: str | None = None,
        add_to_fallbacks: bool = False,
        cross_provider_failover: bool | None = None,
        preemptive_headroom_pct: int | None = None,
    ) -> JsonObject:
        """Auto-detect, validate, save, refresh models, and return instant quick options."""
        detection = detect_api_key_candidates(raw_key)
        cleaned_key = detection.normalized_key
        if not cleaned_key:
            return {
                "applied": False,
                "error": "Paste a non-empty API key first.",
            }

        candidate_tuples = tuple(
            (m.provider_id, m.display_name, m.confidence) for m in detection.candidates
        )
        chosen_pid, pre_verified, pick_error = await self._pick_provider_for_key(
            cleaned_key=cleaned_key,
            requested_provider_id=provider_id,
            candidates=candidate_tuples,
        )
        if chosen_pid is None:
            return {
                "applied": False,
                "error": pick_error or "Could not match a provider.",
                "masked_preview": detection.masked_preview,
                "candidates": [
                    {
                        "provider_id": m.provider_id,
                        "display_name": m.display_name,
                        "confidence": m.confidence,
                        "reason": m.reason,
                    }
                    for m in detection.candidates
                ],
            }

        descriptor = PROVIDER_CATALOG[chosen_pid]
        assert descriptor.credential_env is not None
        cred_env = descriptor.credential_env

        existing_keys = [
            secret.get_secret_value()
            for secret in self.settings.providers[chosen_pid].api_keys
        ]
        already_present = cleaned_key in existing_keys

        updates: dict[str, ConfigInputValue] = {}
        config_payload = await self.admin_config()
        fields_raw = config_payload.get("fields")
        fields_list = fields_raw if isinstance(fields_raw, list) else []
        field_obj = next(
            (
                item
                for item in fields_list
                if isinstance(item, dict) and item.get("key") == cred_env
            ),
            None,
        )
        if not already_present:
            cred_value = field_obj.get("value") if isinstance(field_obj, dict) else None
            if (
                not isinstance(cred_value, dict)
                or not isinstance(cred_value.get("revision"), str)
                or not isinstance(cred_value.get("entries"), list)
            ):
                return {
                    "applied": False,
                    "error": f"Provider credential field {cred_env} is locked by environment variables.",
                }
            entries_copy: list[JsonValue] = [
                {"retain": item["reference"]}
                for item in cred_value["entries"]
                if isinstance(item, dict) and isinstance(item.get("reference"), int)
            ]
            entries_copy.append({"value": cleaned_key})
            updates[cred_env] = {
                "revision": cred_value["revision"],
                "entries": entries_copy,
            }

        if enable_smart_routing:
            updates["SMART_AUTO_KEY_ROTATION"] = "true"
            configured_other = any(
                pid != chosen_pid and bool(cfg.api_keys)
                for pid, cfg in self.settings.providers.items()
            )
            if configured_other:
                updates["SMART_CROSS_PROVIDER_FAILOVER"] = "true"

        if strategy is not None:
            try:
                SmartRoutingStrategy(strategy)
                updates["SMART_ROUTING_STRATEGY"] = strategy
            except ValueError:
                pass

        if cross_provider_failover is not None:
            updates["SMART_CROSS_PROVIDER_FAILOVER"] = (
                "true" if cross_provider_failover else "false"
            )

        if preemptive_headroom_pct is not None and 0 <= preemptive_headroom_pct <= 95:
            updates["SMART_PREEMPTIVE_HEADROOM_PCT"] = str(preemptive_headroom_pct)

        recommended = recommended_model_for_provider(chosen_pid)
        if recommended is not None and isinstance(assign_tier, str):
            tier_env_map = {
                "default": "MODEL",
                "fable": "MODEL_FABLE",
                "opus": "MODEL_OPUS",
                "sonnet": "MODEL_SONNET",
                "haiku": "MODEL_HAIKU",
            }
            tier_key = tier_env_map.get(assign_tier.strip().lower())
            if tier_key:
                updates[tier_key] = f"{chosen_pid}/{recommended}"

        if add_to_fallbacks and recommended is not None:
            new_ref = f"{chosen_pid}/{recommended}"
            existing_fb = [entry.model for entry in self.settings.model_fallbacks or ()]
            if new_ref not in existing_fb:
                existing_fb.append(new_ref)
                updates["MODEL_FALLBACKS"] = ", ".join(existing_fb)
        current_model_pid = parse_provider_type(self.settings.model)
        current_pid_has_keys = bool(self.settings.providers[current_model_pid].api_keys)
        model_field = next(
            (
                item
                for item in fields_list
                if isinstance(item, dict) and item.get("key") == "MODEL"
            ),
            None,
        )
        model_locked = isinstance(model_field, dict) and bool(model_field.get("locked"))
        should_promote_default = (not model_locked) and (
            set_default_model or (not current_pid_has_keys and recommended is not None)
        )
        if should_promote_default and recommended is not None:
            updates["MODEL"] = f"{chosen_pid}/{recommended}"

        apply_result: JsonObject = {"applied": True, "errors": []}
        if updates:
            apply_result = await self.apply_admin_config(updates)
            if not apply_result.get("applied", False):
                errors = apply_result.get("errors")
                err_msg = (
                    str(errors[0])
                    if isinstance(errors, list) and errors
                    else "Could not apply key configuration."
                )
                return {
                    "applied": False,
                    "provider_id": chosen_pid,
                    "display_name": descriptor.display_name,
                    "error": err_msg,
                    "masked_preview": detection.masked_preview,
                    "candidates": [
                        {
                            "provider_id": m.provider_id,
                            "display_name": m.display_name,
                            "confidence": m.confidence,
                            "reason": m.reason,
                        }
                        for m in detection.candidates
                    ],
                }

        # Clear stale auth quarantine on this provider cleanly & refresh catalog models.
        await self.provider_manager.refresh_provider(chosen_pid)
        refreshed_infos = [
            info.model_id.partition("/")[2]
            for info in self.provider_manager.cached_prefixed_model_infos()
            if info.model_id.startswith(f"{chosen_pid}/")
        ]
        ranked_models = sorted(
            refreshed_infos,
            key=lambda mid: model_quality_score(chosen_pid, mid),
            reverse=True,
        )[:8]
        best_discovered = ranked_models[0] if ranked_models else recommended
        if (
            should_promote_default
            and best_discovered
            and best_discovered != recommended
        ):
            await self.apply_admin_config({"MODEL": f"{chosen_pid}/{best_discovered}"})

        final_keys = self.settings.providers[chosen_pid].api_keys
        key_number = len(final_keys)
        for idx, secret in enumerate(final_keys, start=1):
            if secret.get_secret_value() == cleaned_key:
                key_number = idx
                break

        checks_raw = apply_result.get("credential_checks")
        verified = pre_verified or (
            isinstance(checks_raw, list)
            and any(
                isinstance(item, dict)
                and item.get("status") == CredentialStatus.VERIFIED.value
                for item in checks_raw
            )
        )
        return {
            "applied": True,
            "verified": verified,
            "already_present": already_present,
            "provider_id": chosen_pid,
            "display_name": descriptor.display_name,
            "credential_env": cred_env,
            "masked_preview": detection.masked_preview,
            "key_number": key_number,
            "total_keys": len(final_keys),
            "recommended_model": (
                f"{chosen_pid}/{best_discovered}" if best_discovered else None
            ),
            "discovered_models": [f"{chosen_pid}/{m}" for m in ranked_models],
            "default_model": self.settings.model,
            "smart_auto_key_rotation": self.settings.smart_auto_key_rotation,
            "smart_cross_provider_failover": self.settings.smart_cross_provider_failover,
            "strategy": self.settings.smart_routing_strategy.value,
            "candidates": [
                {
                    "provider_id": m.provider_id,
                    "display_name": m.display_name,
                    "confidence": m.confidence,
                    "reason": m.reason,
                }
                for m in detection.candidates
            ],
        }

    async def routing_health(self) -> JsonObject:
        """Return live key health telemetry and the active smart failover chain."""
        settings = self.settings
        catalog = self.provider_manager.catalog_snapshot()
        router = ModelRouter(
            settings,
            catalog_infos=catalog.model_infos,
            model_info_lookup=self.provider_manager.cached_model_info,
        )
        preview: list[JsonValue] = []
        try:
            route = router.resolve(settings.model)
            all_targets = [route.primary, *(c.target for c in route.fallbacks)]
            tracker = global_key_health_tracker()
            for rank, target in enumerate(all_targets, start=1):
                preview.append(
                    {
                        "rank": rank,
                        "provider_id": target.provider_id,
                        "model": target.provider_model,
                        "ref": target.provider_model_ref,
                        "api_key_number": target.api_key_number,
                        "headroom_pct": round(
                            tracker.headroom_ratio(
                                target.provider_id, target.api_key_number
                            )
                            * 100.0,
                            1,
                        ),
                        "quality_score": round(
                            model_quality_score(
                                target.provider_id, target.provider_model
                            ),
                            1,
                        ),
                    }
                )
        except Exception:
            pass

        multi_key_providers = {
            pid: len(cfg.api_keys)
            for pid, cfg in settings.providers.items()
            if len(cfg.api_keys) > 0
        }
        return {
            "strategy": settings.smart_routing_strategy.value,
            "auto_key_rotation": settings.smart_auto_key_rotation,
            "cross_provider_failover": settings.smart_cross_provider_failover,
            "preemptive_headroom_pct": settings.smart_preemptive_headroom_pct,
            "circuit_breaker_threshold": settings.smart_circuit_breaker_threshold,
            "key_cooldown_seconds": settings.smart_key_cooldown_seconds,
            "max_failover_hops": settings.smart_max_failover_hops,
            "configured_key_counts": multi_key_providers,
            "active_route_chain": preview,
            "telemetry": global_key_health_tracker().snapshot(),
        }

    async def reset_routing_health(self) -> JsonObject:
        """Reset cached key cooldowns, circuit breakers, and auth quarantines."""
        global_key_health_tracker().clear()
        return await self.routing_health()

    async def harness_integrations(self) -> JsonObject:
        """Return live availability, versions, and launch commands for CLI harnesses."""
        raw_report: object = await run_sync_owned(harness_report)
        display_names = {
            "claude": ("Claude Code CLI", "Anthropic's official coding CLI"),
            "codex": ("OpenAI Codex CLI", "OpenAI terminal coding agent"),
            "pi": ("Pi Coding Agent", "Minimal multi-provider coding CLI"),
            "opencode": ("OpenCode CLI", "Open-source terminal coding assistant"),
            "cline": ("Cline CLI", "Autonomous IDE & terminal agent"),
            "hermes": ("Hermes Agent", "Nous Research terminal agent"),
            "dsh": ("DeepSeek Harness", "DeepSeek terminal coding CLI"),
            "grok": ("Grok CLI", "xAI terminal coding assistant"),
            "muse": ("Muse CLI", "Creative & code agent harness"),
            "agy": ("Antigravity CLI", "Gemini Antigravity workspace CLI"),
            "aider": ("Aider Pair", "Git-aware AI pair programmer"),
        }
        items: list[JsonValue] = []
        if isinstance(raw_report, dict):
            for harness_id, details in raw_report.items():
                hid = harness_id if isinstance(harness_id, str) else str(harness_id)
                label, summary = display_names.get(
                    hid, (f"{hid.title()} CLI", "Coding harness")
                )
                installed = False
                status = "not_installed"
                version: str | None = None
                if isinstance(details, dict):
                    raw_installed = details.get("installed")
                    if isinstance(raw_installed, bool):
                        installed = raw_installed
                    raw_status = details.get("status")
                    if isinstance(raw_status, str):
                        status = raw_status
                    raw_ver = details.get("version")
                    if isinstance(raw_ver, str) or raw_ver is None:
                        version = raw_ver
                items.append(
                    {
                        "id": hid,
                        "display_name": label,
                        "summary": summary,
                        "installed": installed,
                        "launch_command": f"uc-{hid}",
                        "alt_command": f"uni {hid}",
                        "status": status,
                        "version": version,
                    }
                )
        proxy_url = local_proxy_root_url(self.settings)
        return {
            "proxy_url": proxy_url,
            "admin_url": local_admin_url(self.settings),
            "default_model": self.settings.model,
            "proxy_auth_enabled": self.settings.proxy_auth_enabled,
            "harnesses": items,
        }

    def _command_backend(self) -> CommandBackendPort:
        return _RuntimeCommandBackend(self)

    async def execute_command(
        self, command_text: str, *, interface: str = "panel"
    ) -> JsonObject:
        res = await execute_ecosystem_command(
            command_text,
            backend=self._command_backend(),
            interface=interface,
        )
        return {
            "ok": res.ok,
            "command": res.command,
            "title": res.title,
            "markdown": res.markdown,
            "data": res.data,
            "mutated": res.mutated,
        }

    async def mcp_request(self, message: JsonObject) -> JsonObject | None:
        return await handle_mcp_request(
            message,
            backend=self._command_backend(),
        )

    async def quota_report(self, *, sync: bool = False) -> JsonObject:
        tracker = global_quota_tracker()
        tracker.bind_path(quota_usage_path())
        if sync:
            await sync_provider_quotas(self.settings, tracker=tracker)
        tracker.flush()
        state = EcosystemStateStore(ecosystem_state_path()).read()
        tracker.evaluate_health_alerts(
            global_key_health_tracker(),
            threshold_pct=state.low_quota_threshold_pct,
            cooldown_seconds=state.alert_cooldown_seconds,
            alerts_enabled=state.alerts_enabled,
        )
        key_counts: dict[str, int] = {}
        for pid in PROVIDER_CATALOG:
            pcfg = self.settings.providers.get(pid)
            if pcfg is not None and pcfg.api_keys:
                key_counts[pid] = len(pcfg.api_keys)
        for cp in self.settings.custom_providers:
            key_counts[cp.provider_id] = max(1, len(cp.api_keys))
        return tracker.pooled_report(
            configured_key_counts=key_counts,
            health=global_key_health_tracker(),
        )

    async def ecosystem_snapshot(self) -> JsonObject:
        store = EcosystemStateStore(ecosystem_state_path())
        state = store.read()
        payload = state.to_json()
        payload["active_model"] = self.settings.model
        return payload

    async def update_ecosystem_preferences(self, patch: JsonObject) -> JsonObject:
        store = EcosystemStateStore(ecosystem_state_path())

        def _apply(st: EcosystemState) -> EcosystemState:
            alerts = st.alerts_enabled
            inline_cmd = st.proxy_inline_commands
            thresh_val = st.low_quota_threshold_pct
            cooldown_val = st.alert_cooldown_seconds
            profile_val = st.routing_profile
            raw_alerts = patch.get("alerts_enabled")
            if isinstance(raw_alerts, bool):
                alerts = raw_alerts
            raw_inline = patch.get("proxy_inline_commands")
            if isinstance(raw_inline, bool):
                inline_cmd = raw_inline
            thresh = patch.get("low_quota_threshold_pct")
            if isinstance(thresh, int) and not isinstance(thresh, bool):
                thresh_val = max(1, min(90, thresh))
            cooldown = patch.get("alert_cooldown_seconds")
            if isinstance(cooldown, int) and not isinstance(cooldown, bool):
                cooldown_val = max(10, min(86400, cooldown))
            prof_raw = patch.get("routing_profile")
            if isinstance(prof_raw, str):
                with contextlib.suppress(ValueError):
                    profile_val = RoutingProfile(prof_raw.lower())
            return replace(
                st,
                alerts_enabled=alerts,
                proxy_inline_commands=inline_cmd,
                low_quota_threshold_pct=thresh_val,
                alert_cooldown_seconds=cooldown_val,
                routing_profile=profile_val,
            )

        updated = store.mutate(_apply)
        payload = updated.to_json()
        payload["active_model"] = self.settings.model
        return payload

    async def claude_commands_info(self) -> JsonObject:
        return await run_sync_owned(claude_commands_status)

    async def install_claude_commands(self) -> JsonObject:
        return await run_sync_owned(install_claude_commands_and_mcp)

    async def uninstall_claude_commands(self) -> JsonObject:
        return await run_sync_owned(uninstall_claude_commands_and_mcp)

    async def autostart_info(self) -> JsonObject:
        port = self.settings.port
        return await run_sync_owned(lambda: autostart_status(in_server=True, port=port))

    async def update_autostart(self, patch: JsonObject) -> JsonObject:
        port = self.settings.port

        def _apply() -> JsonObject:
            st = EcosystemStateStore(ecosystem_state_path()).read()
            enabled = patch.get("autostart_on_login")
            mode_raw = patch.get("background_mode")
            mode = st.background_mode
            if isinstance(mode_raw, str):
                with contextlib.suppress(ValueError):
                    mode = BackgroundMode(mode_raw.lower())
            if isinstance(enabled, bool) or isinstance(mode_raw, str):
                set_login_autostart(
                    enabled if isinstance(enabled, bool) else st.autostart_on_login,
                    mode=mode,
                )
            harnesses_patch = patch.get("harnesses")
            if not isinstance(harnesses_patch, dict):
                harnesses_patch = patch.get("autostart_harnesses")
            if isinstance(harnesses_patch, dict):
                clean = {
                    k: v for k, v in harnesses_patch.items() if isinstance(v, bool)
                }
                sync_targeted_shims(clean)
            elif patch.get("sync_shims") is True:
                sync_targeted_shims()
            if patch.get("ensure_path") is True:
                ensure_shims_on_path()
            elif patch.get("remove_path") is True:
                remove_shims_from_path()
            raw_inline_cmd = patch.get("proxy_inline_commands")
            if isinstance(raw_inline_cmd, bool):
                flag = raw_inline_cmd
                EcosystemStateStore(ecosystem_state_path()).mutate(
                    lambda cur: replace(cur, proxy_inline_commands=flag)
                )
            return autostart_status(in_server=True, port=port)

        return await run_sync_owned(_apply)

    async def launch_autostart(self, mode: str | None = None) -> JsonObject:
        port = self.settings.port

        def _launch() -> JsonObject:
            st = EcosystemStateStore(ecosystem_state_path()).read()
            target_mode = st.background_mode
            if isinstance(mode, str):
                with contextlib.suppress(ValueError):
                    target_mode = BackgroundMode(mode.lower())
            already_running = True  # inside the running HTTP server
            if target_mode is BackgroundMode.SILENT and already_running:
                return {
                    "launched": True,
                    "already_running": True,
                    "pid": os.getpid(),
                    "mode": target_mode.value,
                    "detail": f"Already running silently on http://127.0.0.1:{port}.",
                    "status": autostart_status(in_server=True, port=port),
                }
            pid = spawn_silent_background_server(mode=target_mode)
            detail = (
                "System tray launched and attached to the running server."
                if target_mode is BackgroundMode.TRAY
                else f"Launched UniClaude ({target_mode.value})."
            )
            return {
                "launched": pid is not None,
                "already_running": already_running if target_mode is BackgroundMode.SILENT else False,
                "pid": pid,
                "mode": target_mode.value,
                "detail": detail,
                "status": autostart_status(in_server=True, port=port),
            }

        return await run_sync_owned(_launch)

    async def cache_stats(self) -> JsonObject:
        return global_response_cache().stats()

    async def configure_cache(self, patch: JsonObject) -> JsonObject:
        enabled = patch.get("enabled")
        ttl = patch.get("ttl_seconds")
        max_entries = patch.get("max_entries")
        max_temp = patch.get("max_temperature")
        return global_response_cache().configure(
            enabled=enabled if isinstance(enabled, bool) else None,
            ttl_seconds=float(ttl) if isinstance(ttl, int | float) else None,
            max_entries=int(max_entries) if isinstance(max_entries, int) else None,
            max_temperature=float(max_temp)
            if isinstance(max_temp, int | float)
            else None,
        )

    async def clear_cache(self) -> JsonObject:
        removed = global_response_cache().clear()
        return {"cleared_entries": removed, "stats": global_response_cache().stats()}

    async def bandit_config(self) -> JsonObject:
        return global_bandit_store().snapshot()

    async def update_bandit_config(self, patch: JsonObject) -> JsonObject:
        return global_bandit_store().update(patch)

    async def routing_penalties(self) -> JsonObject:
        store = global_bandit_store()
        weights = store.effective_weights()
        tracker = global_key_health_tracker()
        rows: list[JsonValue] = []
        for pid, cfg in self.settings.providers.items():
            if not cfg.api_keys:
                continue
            for key_num in range(1, len(cfg.api_keys) + 1):
                hr = tracker.headroom_ratio(pid, key_num)
                rec_info = tracker.snapshot()
                avg_rel = 0.92 if hr > 0.5 else max(0.25, hr)
                scored = score_candidate(
                    reliability=avg_rel,
                    speed=0.80 if pid in {"groq", "cerebras"} else 0.65,
                    intelligence=0.85
                    if pid in {"anthropic", "gemini", "openai_api", "nvidia_nim"}
                    else 0.72,
                    headroom_factor=hr,
                    rate_limit_factor=1.0 if hr > 0.1 else 0.25,
                    weights=weights,
                )
                row: dict[str, JsonValue] = {
                    "provider_id": pid,
                    "api_key_number": key_num,
                    "active_cooldowns": len(rec_info),
                    **scored,
                }
                rows.append(row)
        rows.sort(
            key=lambda r: (
                float(r["effective"])
                if isinstance(r, dict) and isinstance(r.get("effective"), int | float)
                else 0.0
            ),
            reverse=True,
        )
        return {
            "effective_weights": weights.to_json(),
            "key_selection_policy": store.key_policy().value,
            "candidates": rows,
        }

    async def quota_forecast(self) -> JsonObject:
        quota_snap = await self.quota_report(sync=False)
        providers_raw = quota_snap.get("providers")
        forecasts: list[JsonValue] = []
        low_balance_count = 0
        if isinstance(providers_raw, list):
            for entry in providers_raw:
                if not isinstance(entry, dict):
                    continue
                pid = str(entry.get("provider_id", ""))
                used_raw = entry.get("requests_today")
                rem_raw = entry.get("remaining_requests")
                lim_raw = entry.get("limit_requests")
                reset_raw = entry.get("reset_at")
                f = compute_provider_forecast(
                    provider_id=pid,
                    used=used_raw if isinstance(used_raw, int) else None,
                    remaining=rem_raw if isinstance(rem_raw, int) else None,
                    limit=lim_raw if isinstance(lim_raw, int) else None,
                    recent_requests=used_raw if isinstance(used_raw, int) else 0,
                    reset_at_iso=reset_raw if isinstance(reset_raw, str) else None,
                )
                if f.get("low_balance") is True:
                    low_balance_count += 1
                forecasts.append(f)
        return {
            "low_balance_count": low_balance_count,
            "providers": forecasts,
        }

    async def free_tier_info(self) -> JsonObject:
        configured = {
            pid
            for pid, cfg in self.settings.providers.items()
            if bool(cfg.api_keys) or PROVIDER_CATALOG[pid].local
        }
        return free_tier_summary(configured)


class _RuntimeCommandBackend:
    """Direct in-process adapter implementing CommandBackendPort for ApplicationRuntime."""

    def __init__(self, runtime: ApplicationRuntime) -> None:
        self._runtime = runtime

    def current_settings(self) -> Settings:
        return self._runtime.settings

    def catalog_data(self) -> tuple[list[str], dict[str, ProviderModelInfo]]:
        catalog = read_model_catalog(self._runtime.provider_manager)
        refs = [m.provider_model_ref for m in catalog.models]
        snap = self._runtime.provider_manager.catalog_snapshot()
        infos: dict[str, ProviderModelInfo] = {}
        for info in snap.model_infos:
            infos[info.model_id] = info
        return refs, infos

    async def apply_config_values(self, values: dict[str, str]) -> tuple[bool, str]:
        val_state = await self._runtime.admin_values()
        for key, desired in values.items():
            current = val_state.get(key)
            if (
                current is not None
                and is_locked_source(current.source)
                and (current.value or "") != desired
            ):
                return (
                    False,
                    f"{key} is overridden by process environment variable `{key}`; unset it in your shell before switching.",
                )
        result = await self._runtime.apply_admin_config(values)
        if result.get("applied") is False:
            errs = result.get("errors")
            msg = (
                str(errs[0])
                if isinstance(errs, list) and errs
                else "Configuration rejected."
            )
            return False, msg
        return True, "applied"

    async def refresh_models_and_quotas(self) -> dict[str, int]:
        refreshed = await self._runtime.refresh_models()
        quota_res = await sync_provider_quotas(
            self._runtime.settings, tracker=global_quota_tracker()
        )
        return {
            "refreshed_providers": len(refreshed.refreshed_provider_ids),
            "synced_quota_keys": quota_res.get("synced_keys", 0),
        }

    async def reset_key_health(self) -> None:
        await self._runtime.reset_routing_health()

    def recent_log_lines(self, max_lines: int) -> list[str]:
        tail = _read_log_tail(server_log_path(), max_lines, None, None)
        entries = tail.get("entries")
        if not isinstance(entries, list):
            return []
        out: list[str] = []
        for entry in entries:
            if isinstance(entry, dict):
                ts = str(entry.get("timestamp", ""))[:19]
                lvl = str(entry.get("level", "INFO"))
                msg = str(entry.get("message", ""))
                out.append(f"[{ts}] {lvl} {msg}")
        return out

    def server_uptime_seconds(self) -> float | None:
        return max(0.0, time.monotonic() - self._runtime._started_monotonic)

    async def test_provider(self, provider_id: str) -> JsonObject:
        return await self._runtime.test_provider(provider_id)

    def autostart_info(self) -> JsonObject:
        return autostart_status()

    def configure_autostart(
        self,
        *,
        enabled: bool | None = None,
        mode: str | None = None,
        shims: dict[str, bool] | None = None,
    ) -> JsonObject:
        st = EcosystemStateStore(ecosystem_state_path()).read()
        bg_mode = st.background_mode
        if isinstance(mode, str):
            with contextlib.suppress(ValueError):
                bg_mode = BackgroundMode(mode.lower())
        if enabled is not None or mode is not None:
            set_login_autostart(
                enabled if enabled is not None else st.autostart_on_login,
                mode=bg_mode,
            )
        if shims:
            sync_targeted_shims(shims)
        return autostart_status()


_LOG_LEVEL_ORDER = {
    "TRACE": 5,
    "DEBUG": 10,
    "INFO": 20,
    "SUCCESS": 25,
    "WARNING": 30,
    "ERROR": 40,
    "CRITICAL": 50,
}


def _close_studio_windows() -> None:
    """Post WM_CLOSE to any top-level UniClaude desktop window on Windows."""
    import ctypes
    import sys
    from ctypes import wintypes

    if sys.platform != "win32":
        return

    wm_close = 0x0010
    user32 = ctypes.windll.user32
    enum_proc_type = ctypes.WINFUNCTYPE(wintypes.BOOL, wintypes.HWND, wintypes.LPARAM)

    def _on_window(hwnd: int, _lparam: int) -> bool:
        if not user32.IsWindowVisible(hwnd):
            return True
        raw_len: object = user32.GetWindowTextLengthW(hwnd)
        length = raw_len if isinstance(raw_len, int) else 0
        if length <= 0:
            return True
        buf = ctypes.create_unicode_buffer(length + 1)
        user32.GetWindowTextW(hwnd, buf, length + 1)
        raw_title: object = getattr(buf, "value", "")
        title = raw_title.strip() if isinstance(raw_title, str) else ""
        if title in {"UniClaude", "Uni-Claude Studio"} or title.startswith(("UniClaude —", "Uni-Claude —")):
            user32.PostMessageW(hwnd, wm_close, 0, 0)
        return True

    with contextlib.suppress(Exception):
        user32.EnumWindows(enum_proc_type(_on_window), 0)


def _read_log_tail(
    log_path: Path,
    max_lines: int,
    level_filter: str | None,
    query_filter: str | None,
) -> JsonObject:
    if not log_path.is_file():
        return {
            "path": str(log_path),
            "exists": False,
            "entries": [],
            "total_matched": 0,
        }
    try:
        file_size = log_path.stat().st_size
        max_bytes = 512 * 1024
        with log_path.open("rb") as handle:
            if file_size > max_bytes:
                handle.seek(file_size - max_bytes)
                # Drop potentially partial first line after seeking.
                handle.readline()
            raw_text = handle.read().decode("utf-8", errors="replace")
    except OSError as exc:
        return {
            "path": str(log_path),
            "exists": True,
            "error": str(exc),
            "entries": [],
            "total_matched": 0,
        }

    min_severity = _LOG_LEVEL_ORDER.get(level_filter or "", 0)
    matched: list[JsonObject] = []
    for raw_line in raw_text.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        entry = _parse_log_line(line)
        entry_level = str(entry.get("level", "INFO")).upper()
        if min_severity and _LOG_LEVEL_ORDER.get(entry_level, 20) < min_severity:
            continue
        if query_filter:
            haystack = f"{entry_level} {entry.get('message', '')} {entry.get('module', '')}".casefold()
            if query_filter not in haystack:
                continue
        matched.append(entry)

    tail: list[JsonValue] = list(matched[-max_lines:])
    return {
        "path": str(log_path),
        "exists": True,
        "entries": tail,
        "total_matched": len(matched),
    }


def _parse_log_line(line: str) -> JsonObject:
    try:
        parsed = load_json_value(line)
    except ValueError:
        return {
            "timestamp": "",
            "level": "INFO",
            "message": redact_sensitive_error_text(line),
            "module": "",
        }
    if not isinstance(parsed, dict):
        return {
            "timestamp": "",
            "level": "INFO",
            "message": redact_sensitive_error_text(line),
            "module": "",
        }
    record = parsed.get("record")
    if not isinstance(record, dict):
        text = parsed.get("text")
        return {
            "timestamp": "",
            "level": "INFO",
            "message": redact_sensitive_error_text(
                text if isinstance(text, str) else line
            ),
            "module": "",
        }
    time_obj = record.get("time")
    timestamp = str(time_obj.get("repr", "")) if isinstance(time_obj, dict) else ""
    level_obj = record.get("level")
    level = (
        str(level_obj.get("name", "INFO")) if isinstance(level_obj, dict) else "INFO"
    )
    message_raw = record.get("message")
    message = (
        message_raw
        if isinstance(message_raw, str)
        else str(parsed.get("text", line)).strip()
    )
    module_raw = record.get("name")
    module = module_raw if isinstance(module_raw, str) else ""
    return {
        "timestamp": timestamp,
        "level": level,
        "message": redact_sensitive_error_text(message),
        "module": module,
    }

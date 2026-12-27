"""Official provider quota & credit balance synchronization (never fabricated)."""

import asyncio
import hashlib
import time

import httpx
from loguru import logger

from uni_claude.config.provider_catalog import PROVIDER_CATALOG
from uni_claude.config.settings import Settings
from uni_claude.core.json_types import JsonObject, load_json_value
from uni_claude.core.quota_tracker import QuotaUsageTracker, global_quota_tracker

_SYNC_TIMEOUT_SECONDS = 5.0


def _fingerprint_key(secret: str) -> str:
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()[:12]


async def _sync_openrouter_key(
    client: httpx.AsyncClient,
    *,
    api_key: str,
    key_number: int,
) -> JsonObject | None:
    headers = {"Authorization": f"Bearer {api_key}"}
    try:
        key_resp = await client.get(
            "https://openrouter.ai/api/v1/key",
            headers=headers,
            timeout=_SYNC_TIMEOUT_SECONDS,
        )
    except httpx.HTTPError:
        return None
    if key_resp.status_code != 200:
        return None
    try:
        payload = load_json_value(key_resp.text)
    except ValueError:
        return None
    if not isinstance(payload, dict):
        return None
    data = payload.get("data")
    if not isinstance(data, dict):
        return None

    limit_val = data.get("limit")
    rem_val = data.get("limit_remaining")
    usage_val = data.get("usage")
    limit_usd = float(limit_val) if isinstance(limit_val, (int, float)) else None
    rem_usd = float(rem_val) if isinstance(rem_val, (int, float)) else None
    used_usd = float(usage_val) if isinstance(usage_val, (int, float)) else None
    scope = "key"

    # Fall back to account credits endpoint if per-key cap is unlimited (None).
    if limit_usd is None:
        try:
            cred_resp = await client.get(
                "https://openrouter.ai/api/v1/credits",
                headers=headers,
                timeout=_SYNC_TIMEOUT_SECONDS,
            )
            if cred_resp.status_code == 200:
                cred_json = load_json_value(cred_resp.text)
                cred_data = (
                    cred_json.get("data") if isinstance(cred_json, dict) else None
                )
                if isinstance(cred_data, dict):
                    tot = cred_data.get("total_credits")
                    used_c = cred_data.get("total_usage")
                    if isinstance(tot, (int, float)) and isinstance(
                        used_c, (int, float)
                    ):
                        limit_usd = float(tot)
                        used_usd = float(used_c)
                        rem_usd = max(0.0, limit_usd - used_usd)
                        scope = "account"
        except httpx.HTTPError:
            pass

    return {
        "provider_id": "open_router",
        "api_key_number": key_number,
        "quota_scope": scope,
        "account_id": f"or:{_fingerprint_key(api_key)}"
        if scope == "account"
        else f"key:{key_number}",
        "limit_usd": round(limit_usd, 6) if limit_usd is not None else None,
        "remaining_usd": round(rem_usd, 6) if rem_usd is not None else None,
        "used_usd": round(used_usd, 6) if used_usd is not None else None,
        "source": "provider_api",
        "last_synced_at": round(time.time(), 3),
    }


async def _sync_deepseek_balance(
    client: httpx.AsyncClient,
    *,
    api_key: str,
    key_number: int,
) -> JsonObject | None:
    try:
        resp = await client.get(
            "https://api.deepseek.com/user/balance",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=_SYNC_TIMEOUT_SECONDS,
        )
    except httpx.HTTPError:
        return None
    if resp.status_code != 200:
        return None
    try:
        payload = load_json_value(resp.text)
    except ValueError:
        return None
    if not isinstance(payload, dict):
        return None
    infos = payload.get("balance_infos")
    if not isinstance(infos, list) or not infos:
        return None
    first = infos[0] if isinstance(infos[0], dict) else None
    if first is None:
        return None
    raw_bal = first.get("total_balance")
    try:
        rem_usd = float(str(raw_bal))
    except ValueError:
        return None
    return {
        "provider_id": "deepseek",
        "api_key_number": key_number,
        "quota_scope": "account",
        "account_id": "deepseek_account",
        "limit_usd": rem_usd,
        "remaining_usd": rem_usd,
        "used_usd": 0.0,
        "source": "provider_api",
        "last_synced_at": round(time.time(), 3),
    }


async def _sync_siliconflow_balance(
    client: httpx.AsyncClient,
    *,
    api_key: str,
    key_number: int,
) -> JsonObject | None:
    try:
        resp = await client.get(
            "https://api.siliconflow.com/v1/user/info",
            headers={"Authorization": f"Bearer {api_key}"},
            timeout=_SYNC_TIMEOUT_SECONDS,
        )
    except httpx.HTTPError:
        return None
    if resp.status_code != 200:
        return None
    try:
        payload = load_json_value(resp.text)
    except ValueError:
        return None
    if not isinstance(payload, dict):
        return None
    data = payload.get("data")
    if not isinstance(data, dict):
        return None
    raw_bal = data.get("totalBalance") or data.get("balance")
    if raw_bal is None:
        return None
    try:
        rem_usd = float(str(raw_bal))
    except ValueError:
        return None
    acct = data.get("id")
    return {
        "provider_id": "siliconflow",
        "api_key_number": key_number,
        "quota_scope": "account",
        "account_id": str(acct) if acct is not None else "siliconflow_account",
        "limit_usd": rem_usd,
        "remaining_usd": rem_usd,
        "used_usd": 0.0,
        "source": "provider_api",
        "last_synced_at": round(time.time(), 3),
    }


async def sync_provider_quotas(
    settings: Settings,
    *,
    tracker: QuotaUsageTracker | None = None,
) -> dict[str, int]:
    """Query official balance/quota APIs for configured providers without touching secrets."""
    quota_tracker = tracker or global_quota_tracker()
    tasks: list[asyncio.Task[JsonObject | None]] = []

    async with httpx.AsyncClient() as client:
        for pid in PROVIDER_CATALOG:
            pcfg = settings.providers.get(pid)
            keys = pcfg.api_keys if pcfg is not None else ()
            if not keys:
                continue
            for idx, secret in enumerate(keys, start=1):
                key_str = secret.get_secret_value().strip()
                if not key_str:
                    continue
                if pid == "open_router":
                    tasks.append(
                        asyncio.create_task(
                            _sync_openrouter_key(
                                client, api_key=key_str, key_number=idx
                            )
                        )
                    )
                elif pid == "deepseek":
                    tasks.append(
                        asyncio.create_task(
                            _sync_deepseek_balance(
                                client, api_key=key_str, key_number=idx
                            )
                        )
                    )
                elif pid == "siliconflow":
                    tasks.append(
                        asyncio.create_task(
                            _sync_siliconflow_balance(
                                client, api_key=key_str, key_number=idx
                            )
                        )
                    )

        results = await asyncio.gather(*tasks, return_exceptions=True)

    synced = 0
    for item in results:
        if isinstance(item, Exception):
            logger.debug("Provider quota sync skipped one key: {}", type(item).__name__)
            continue
        if isinstance(item, dict):
            pid = str(item.get("provider_id", ""))
            knum = item.get("api_key_number")
            if pid and isinstance(knum, int):
                quota_tracker.set_provider_quota(
                    provider_id=pid, api_key_number=knum, snapshot=item
                )
                synced += 1

    quota_tracker.flush()
    return {"synced_keys": synced}

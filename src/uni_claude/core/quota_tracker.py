"""Aggregated API quota, token usage, cost estimation, and deduplicated alerts."""

import threading
import time
from datetime import UTC, datetime
from pathlib import Path

from uni_claude.core.atomic_json import (
    mutate_json_object_locked,
    read_json_object_safe,
)
from uni_claude.core.json_types import JsonObject, JsonValue
from uni_claude.core.smart_routing import KeyHealthTracker, global_key_health_tracker

_FLUSH_INTERVAL_SECONDS = 5.0
_MAX_DAILY_BUCKETS = 45
_MAX_MONTHLY_BUCKETS = 18
_MAX_ALERTS = 50

# Approximate per-million-token USD pricing (input, output). Always marked estimated.
_MODEL_PRICE_PER_MTOK: tuple[tuple[str, float, float], ...] = (
    ("nvidia_nim/", 0.0, 0.0),
    ("groq/", 0.0, 0.0),
    ("cerebras/", 0.0, 0.0),
    ("sambanova/", 0.0, 0.0),
    ("ollama/", 0.0, 0.0),
    ("lmstudio/", 0.0, 0.0),
    ("llamacpp/", 0.0, 0.0),
    (":free", 0.0, 0.0),
    ("claude-opus-4", 15.0, 75.0),
    ("claude-sonnet-4", 3.0, 15.0),
    ("claude-3-7-sonnet", 3.0, 15.0),
    ("claude-3-5-sonnet", 3.0, 15.0),
    ("claude-3-5-haiku", 0.8, 4.0),
    ("haiku", 0.8, 4.0),
    ("gpt-5", 10.0, 30.0),
    ("gpt-4.1-mini", 0.4, 1.6),
    ("gpt-4.1-nano", 0.1, 0.4),
    ("gpt-4.1", 2.0, 8.0),
    ("gpt-4o-mini", 0.15, 0.6),
    ("gpt-4o", 2.5, 10.0),
    ("o3-pro", 20.0, 80.0),
    ("o3", 2.0, 8.0),
    ("o4-mini", 1.1, 4.4),
    ("gemini-2.5-pro", 1.25, 10.0),
    ("gemini-2.5-flash", 0.15, 0.6),
    ("deepseek-reasoner", 0.55, 2.19),
    ("deepseek-r1", 0.55, 2.19),
    ("deepseek-chat", 0.27, 1.10),
    ("deepseek-v3", 0.27, 1.10),
    ("grok-3", 3.0, 15.0),
    ("mistral-large", 2.0, 6.0),
    ("codestral", 0.3, 0.9),
)


def estimate_cost_usd(
    provider_id: str,
    model_id: str,
    input_tokens: int,
    output_tokens: int,
) -> float:
    """Estimate USD cost for a request based on known token rates."""
    if input_tokens <= 0 and output_tokens <= 0:
        return 0.0
    ref = f"{provider_id}/{model_id}".lower()
    in_rate = 1.0
    out_rate = 3.0
    for token, r_in, r_out in _MODEL_PRICE_PER_MTOK:
        if token in ref:
            in_rate, out_rate = r_in, r_out
            break
    cost = (
        (max(0, input_tokens) * in_rate) + (max(0, output_tokens) * out_rate)
    ) / 1_000_000.0
    return round(cost, 6)


def _new_bucket() -> JsonObject:
    return {
        "requests": 0,
        "failed_requests": 0,
        "input_tokens": 0,
        "output_tokens": 0,
        "estimated_cost_usd": 0.0,
    }


def _bump_bucket(
    bucket: JsonObject,
    *,
    input_tokens: int,
    output_tokens: int,
    cost_usd: float,
    failed: bool,
) -> None:
    req = bucket.get("requests")
    fail = bucket.get("failed_requests")
    in_tok = bucket.get("input_tokens")
    out_tok = bucket.get("output_tokens")
    prev_cost = bucket.get("estimated_cost_usd")
    bucket["requests"] = (req if isinstance(req, int) else 0) + 1
    bucket["failed_requests"] = (fail if isinstance(fail, int) else 0) + (
        1 if failed else 0
    )
    bucket["input_tokens"] = (in_tok if isinstance(in_tok, int) else 0) + max(
        0, input_tokens
    )
    bucket["output_tokens"] = (out_tok if isinstance(out_tok, int) else 0) + max(
        0, output_tokens
    )
    bucket["estimated_cost_usd"] = round(
        (float(prev_cost) if isinstance(prev_cost, (int, float)) else 0.0) + cost_usd,
        6,
    )


def _merge_buckets(target: dict[str, JsonObject], incoming: JsonValue) -> None:
    if not isinstance(incoming, dict):
        return
    for name, raw_b in incoming.items():
        if not isinstance(name, str) or not isinstance(raw_b, dict):
            continue
        bucket = target.setdefault(name, _new_bucket())
        for field in ("requests", "failed_requests", "input_tokens", "output_tokens"):
            val = raw_b.get(field)
            cur = bucket.get(field)
            if isinstance(val, int) and not isinstance(val, bool):
                bucket[field] = max(cur if isinstance(cur, int) else 0, val)
        cost = raw_b.get("estimated_cost_usd")
        cur_cost = bucket.get("estimated_cost_usd")
        if isinstance(cost, (int, float)) and not isinstance(cost, bool):
            bucket["estimated_cost_usd"] = max(
                float(cur_cost) if isinstance(cur_cost, (int, float)) else 0.0,
                float(cost),
            )


class QuotaUsageTracker:
    """In-memory fast usage/quota tracker with debounced cross-process persistence."""

    def __init__(self, path: Path | None = None) -> None:
        self._path = path
        self._lock = threading.Lock()
        self._loaded = False
        self._dirty = False
        self._last_flush_at = 0.0
        self._providers: dict[str, JsonObject] = {}
        self._keys: dict[str, JsonObject] = {}
        self._models: dict[str, JsonObject] = {}
        self._daily: dict[str, JsonObject] = {}
        self._monthly: dict[str, JsonObject] = {}
        self._provider_quotas: dict[str, JsonObject] = {}
        self._alerts: list[JsonObject] = []
        self._alert_dedupe: dict[str, float] = {}
        self._pending_delta: list[
            tuple[str, int, str, int, int, float, bool, str, str]
        ] = []

    def bind_path(self, path: Path) -> None:
        """Bind or rebind the backing JSON path and reset loaded flag."""
        with self._lock:
            self._path = path
            self._loaded = False

    def _ensure_loaded_locked(self) -> None:
        if self._loaded:
            return
        self._loaded = True
        if self._path is None:
            return
        raw = read_json_object_safe(self._path)
        if not raw:
            return
        _merge_buckets(self._providers, raw.get("providers"))
        _merge_buckets(self._keys, raw.get("keys"))
        _merge_buckets(self._models, raw.get("models"))
        _merge_buckets(self._daily, raw.get("daily"))
        _merge_buckets(self._monthly, raw.get("monthly"))
        pq = raw.get("provider_quotas")
        if isinstance(pq, dict):
            for k, v in pq.items():
                if isinstance(k, str) and isinstance(v, dict):
                    self._provider_quotas[k] = dict(v)
        alerts = raw.get("alerts")
        if isinstance(alerts, list):
            self._alerts = [
                dict(a) for a in alerts[-_MAX_ALERTS:] if isinstance(a, dict)
            ]

    def record_request(
        self,
        *,
        provider_id: str,
        api_key_number: int,
        model: str,
        input_tokens: int = 0,
        output_tokens: int = 0,
        failed: bool = False,
        now_dt: datetime | None = None,
    ) -> None:
        """Record one completed or failed request in O(1) memory."""
        dt = now_dt or datetime.now(UTC)
        day_key = dt.strftime("%Y-%m-%d")
        month_key = dt.strftime("%Y-%m")
        cost = estimate_cost_usd(provider_id, model, input_tokens, output_tokens)
        key_id = f"{provider_id}:{api_key_number}"
        model_ref = model if "/" in model else f"{provider_id}/{model}"

        with self._lock:
            self._ensure_loaded_locked()
            _bump_bucket(
                self._providers.setdefault(provider_id, _new_bucket()),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                cost_usd=cost,
                failed=failed,
            )
            _bump_bucket(
                self._keys.setdefault(key_id, _new_bucket()),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                cost_usd=cost,
                failed=failed,
            )
            _bump_bucket(
                self._models.setdefault(model_ref, _new_bucket()),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                cost_usd=cost,
                failed=failed,
            )
            _bump_bucket(
                self._daily.setdefault(day_key, _new_bucket()),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                cost_usd=cost,
                failed=failed,
            )
            _bump_bucket(
                self._monthly.setdefault(month_key, _new_bucket()),
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                cost_usd=cost,
                failed=failed,
            )
            self._pending_delta.append(
                (
                    provider_id,
                    api_key_number,
                    model_ref,
                    input_tokens,
                    output_tokens,
                    cost,
                    failed,
                    day_key,
                    month_key,
                )
            )
            self._dirty = True
            should_flush = (
                self._path is not None
                and (time.monotonic() - self._last_flush_at) >= _FLUSH_INTERVAL_SECONDS
            )

        if should_flush:
            self.flush()

    def set_provider_quota(
        self,
        *,
        provider_id: str,
        api_key_number: int,
        snapshot: JsonObject,
    ) -> None:
        """Store an observed provider quota snapshot (official API or headers)."""
        slot = f"{provider_id}:{api_key_number}"
        with self._lock:
            self._ensure_loaded_locked()
            self._provider_quotas[slot] = dict(snapshot)
            self._dirty = True

    def record_alert(
        self,
        *,
        alert_type: str,
        target: str,
        message: str,
        severity: str = "warn",
        cooldown_seconds: int = 900,
        alerts_enabled: bool = True,
    ) -> bool:
        """Record an alert if notifications are enabled and outside cooldown."""
        if not alerts_enabled:
            return False
        now = time.time()
        dedupe_key = f"{alert_type}:{target}"
        with self._lock:
            self._ensure_loaded_locked()
            last_at = self._alert_dedupe.get(dedupe_key, 0.0)
            if (now - last_at) < max(10, cooldown_seconds):
                return False
            self._alert_dedupe[dedupe_key] = now
            self._alerts.append(
                {
                    "timestamp": round(now, 3),
                    "type": alert_type,
                    "target": target,
                    "severity": severity,
                    "message": message,
                }
            )
            if len(self._alerts) > _MAX_ALERTS:
                self._alerts = self._alerts[-_MAX_ALERTS:]
            self._dirty = True
            return True

    def clear_alerts(self) -> None:
        with self._lock:
            self._ensure_loaded_locked()
            self._alerts.clear()
            self._alert_dedupe.clear()
            self._dirty = True
        self.flush()

    def evaluate_health_alerts(
        self,
        health: KeyHealthTracker,
        *,
        threshold_pct: int,
        cooldown_seconds: int,
        alerts_enabled: bool,
    ) -> None:
        """Emit deduplicated alerts from current key telemetry."""
        if not alerts_enabled:
            return
        snap = health.snapshot()
        raw_keys = snap.get("keys")
        if not isinstance(raw_keys, list):
            return
        for item in raw_keys:
            if not isinstance(item, dict):
                continue
            pid = str(item.get("provider_id", ""))
            knum = item.get("api_key_number", 1)
            status = str(item.get("status", "healthy"))
            headroom = item.get("headroom_pct", 100.0)
            target = f"{pid}:{knum}"
            if status == "auth_quarantined":
                self.record_alert(
                    alert_type="auth_failure",
                    target=target,
                    severity="error",
                    message=f"{pid} key #{knum} authentication failed and is quarantined.",
                    cooldown_seconds=cooldown_seconds,
                    alerts_enabled=alerts_enabled,
                )
            elif status == "cooling":
                self.record_alert(
                    alert_type="rate_limit",
                    target=target,
                    severity="warn",
                    message=f"{pid} key #{knum} hit rate limit; cooling down ({item.get('cooldown_remaining_s')}s).",
                    cooldown_seconds=cooldown_seconds,
                    alerts_enabled=alerts_enabled,
                )
            elif isinstance(headroom, (int, float)) and headroom <= float(
                threshold_pct
            ):
                self.record_alert(
                    alert_type="low_quota",
                    target=target,
                    severity="warn",
                    message=f"{pid} key #{knum} headroom dropped to {headroom}%.",
                    cooldown_seconds=cooldown_seconds,
                    alerts_enabled=alerts_enabled,
                )

    def flush(self) -> None:
        """Flush buffered deltas atomically to disk when dirty."""
        with self._lock:
            if self._path is None or (not self._dirty and not self._pending_delta):
                return
            path = self._path
            deltas = list(self._pending_delta)
            quotas_copy = {k: dict(v) for k, v in self._provider_quotas.items()}
            alerts_copy = [dict(a) for a in self._alerts[-_MAX_ALERTS:]]
            self._pending_delta.clear()
            self._dirty = False
            self._last_flush_at = time.monotonic()

        def _apply(raw: JsonObject) -> JsonObject:
            providers: dict[str, JsonObject] = {}
            keys: dict[str, JsonObject] = {}
            models: dict[str, JsonObject] = {}
            daily: dict[str, JsonObject] = {}
            monthly: dict[str, JsonObject] = {}
            _merge_buckets(providers, raw.get("providers"))
            _merge_buckets(keys, raw.get("keys"))
            _merge_buckets(models, raw.get("models"))
            _merge_buckets(daily, raw.get("daily"))
            _merge_buckets(monthly, raw.get("monthly"))
            for pid, knum, mref, in_t, out_t, cost, failed, d_key, m_key in deltas:
                _bump_bucket(
                    providers.setdefault(pid, _new_bucket()),
                    input_tokens=in_t,
                    output_tokens=out_t,
                    cost_usd=cost,
                    failed=failed,
                )
                _bump_bucket(
                    keys.setdefault(f"{pid}:{knum}", _new_bucket()),
                    input_tokens=in_t,
                    output_tokens=out_t,
                    cost_usd=cost,
                    failed=failed,
                )
                _bump_bucket(
                    models.setdefault(mref, _new_bucket()),
                    input_tokens=in_t,
                    output_tokens=out_t,
                    cost_usd=cost,
                    failed=failed,
                )
                _bump_bucket(
                    daily.setdefault(d_key, _new_bucket()),
                    input_tokens=in_t,
                    output_tokens=out_t,
                    cost_usd=cost,
                    failed=failed,
                )
                _bump_bucket(
                    monthly.setdefault(m_key, _new_bucket()),
                    input_tokens=in_t,
                    output_tokens=out_t,
                    cost_usd=cost,
                    failed=failed,
                )
            sorted_daily = dict(sorted(daily.items())[-_MAX_DAILY_BUCKETS:])
            sorted_monthly = dict(sorted(monthly.items())[-_MAX_MONTHLY_BUCKETS:])
            return {
                "schema_version": 1,
                "updated_at": round(time.time(), 3),
                "providers": dict(providers),
                "keys": dict(keys),
                "models": dict(models),
                "daily": dict(sorted_daily),
                "monthly": dict(sorted_monthly),
                "provider_quotas": dict(quotas_copy),
                "alerts": list(alerts_copy),
            }

        saved = mutate_json_object_locked(path, _apply)
        with self._lock:
            _merge_buckets(self._providers, saved.get("providers"))
            _merge_buckets(self._keys, saved.get("keys"))
            _merge_buckets(self._models, saved.get("models"))
            _merge_buckets(self._daily, saved.get("daily"))
            _merge_buckets(self._monthly, saved.get("monthly"))

    def pooled_report(
        self,
        *,
        configured_key_counts: dict[str, int],
        health: KeyHealthTracker | None = None,
    ) -> JsonObject:
        """Build the aggregated pooled quota + usage breakdown across all keys and providers."""
        tracker = health or global_key_health_tracker()
        health_snap = tracker.snapshot()
        raw_health_keys = health_snap.get("keys")
        health_by_slot: dict[str, JsonObject] = {}
        if isinstance(raw_health_keys, list):
            for entry in raw_health_keys:
                if isinstance(entry, dict):
                    slot = f"{entry.get('provider_id')}:{entry.get('api_key_number')}"
                    health_by_slot[slot] = entry

        with self._lock:
            self._ensure_loaded_locked()
            providers_copy = {k: dict(v) for k, v in self._providers.items()}
            keys_copy = {k: dict(v) for k, v in self._keys.items()}
            models_copy = {k: dict(v) for k, v in self._models.items()}
            daily_copy = {k: dict(v) for k, v in sorted(self._daily.items())}
            monthly_copy = {k: dict(v) for k, v in sorted(self._monthly.items())}
            quotas_copy = {k: dict(v) for k, v in self._provider_quotas.items()}

        # Deduplicate shared account-level dollar/credit quotas so pooled totals never double-count.
        seen_accounts: set[str] = set()
        total_limit_usd = 0.0
        total_used_usd = 0.0
        total_remaining_usd = 0.0
        measurable_usd_providers = 0

        total_requests = 0
        total_failed = 0
        total_input_tokens = 0
        total_output_tokens = 0
        total_estimated_cost = 0.0

        for pb in providers_copy.values():
            total_requests += (
                int(pb["requests"]) if isinstance(pb.get("requests"), int) else 0
            )
            total_failed += (
                int(pb["failed_requests"])
                if isinstance(pb.get("failed_requests"), int)
                else 0
            )
            total_input_tokens += (
                int(pb["input_tokens"])
                if isinstance(pb.get("input_tokens"), int)
                else 0
            )
            total_output_tokens += (
                int(pb["output_tokens"])
                if isinstance(pb.get("output_tokens"), int)
                else 0
            )
            c = pb.get("estimated_cost_usd")
            if isinstance(c, (int, float)):
                total_estimated_cost += float(c)

        all_pids = sorted(
            set(configured_key_counts.keys()) | set(providers_copy.keys())
        )
        provider_cards: list[JsonValue] = []
        key_rows: list[JsonValue] = []

        for pid in all_pids:
            key_total = configured_key_counts.get(pid, 1)
            usage_b = providers_copy.get(pid, _new_bucket())
            p_reqs = (
                int(usage_b["requests"])
                if isinstance(usage_b.get("requests"), int)
                else 0
            )
            p_fail = (
                int(usage_b["failed_requests"])
                if isinstance(usage_b.get("failed_requests"), int)
                else 0
            )
            p_in = (
                int(usage_b["input_tokens"])
                if isinstance(usage_b.get("input_tokens"), int)
                else 0
            )
            p_out = (
                int(usage_b["output_tokens"])
                if isinstance(usage_b.get("output_tokens"), int)
                else 0
            )
            p_cost_raw = usage_b.get("estimated_cost_usd")
            p_cost = float(p_cost_raw) if isinstance(p_cost_raw, (int, float)) else 0.0

            p_limit_usd: float | None = None
            p_rem_usd: float | None = None
            p_used_usd: float | None = None
            p_quota_source = "estimated_usage"
            p_last_sync: float | None = None
            p_status = "healthy"
            p_headrooms: list[float] = []

            for knum in range(1, max(1, key_total) + 1):
                slot = f"{pid}:{knum}"
                h_entry = health_by_slot.get(slot, {})
                q_entry = quotas_copy.get(slot, {})
                k_usage = keys_copy.get(slot, _new_bucket())
                k_status = str(h_entry.get("status", "healthy"))
                if k_status in {"auth_quarantined", "cooling"}:
                    p_status = k_status
                elif k_status == "degraded" and p_status == "healthy":
                    p_status = "degraded"

                hr = h_entry.get("headroom_pct")
                if isinstance(hr, (int, float)):
                    p_headrooms.append(float(hr))

                q_scope = str(q_entry.get("quota_scope", "key"))
                acct_fp = str(q_entry.get("account_id", pid))
                lim = q_entry.get("limit_usd")
                rem = q_entry.get("remaining_usd")
                used = q_entry.get("used_usd")
                synced_at = q_entry.get("last_synced_at")
                source = str(q_entry.get("source", ""))

                if source == "provider_api":
                    p_quota_source = "provider_api"
                elif p_quota_source != "provider_api" and (
                    h_entry.get("remaining_requests") is not None
                    or h_entry.get("remaining_tokens") is not None
                ):
                    p_quota_source = "rate_limit_headers"

                if isinstance(synced_at, (int, float)):
                    p_last_sync = (
                        float(synced_at)
                        if p_last_sync is None
                        else max(p_last_sync, float(synced_at))
                    )

                if isinstance(lim, (int, float)) and isinstance(rem, (int, float)):
                    dedupe_id = (
                        f"{pid}:account:{acct_fp}"
                        if q_scope == "account"
                        else f"{pid}:key:{knum}"
                    )
                    if dedupe_id not in seen_accounts:
                        seen_accounts.add(dedupe_id)
                        total_limit_usd += float(lim)
                        total_remaining_usd += float(rem)
                        used_val = (
                            float(used)
                            if isinstance(used, (int, float))
                            else max(0.0, float(lim) - float(rem))
                        )
                        total_used_usd += used_val
                        measurable_usd_providers += 1
                    p_limit_usd = (
                        (p_limit_usd or 0.0) + float(lim)
                        if q_scope == "key"
                        else float(lim)
                    )
                    p_rem_usd = (
                        (p_rem_usd or 0.0) + float(rem)
                        if q_scope == "key"
                        else float(rem)
                    )
                    if isinstance(used, (int, float)):
                        p_used_usd = (
                            (p_used_usd or 0.0) + float(used)
                            if q_scope == "key"
                            else float(used)
                        )

                key_rows.append(
                    {
                        "provider_id": pid,
                        "api_key_number": knum,
                        "status": k_status,
                        "headroom_pct": h_entry.get("headroom_pct", 100.0),
                        "remaining_requests": h_entry.get("remaining_requests"),
                        "limit_requests": h_entry.get("limit_requests"),
                        "remaining_tokens": h_entry.get("remaining_tokens"),
                        "limit_tokens": h_entry.get("limit_tokens"),
                        "cooldown_remaining_s": h_entry.get(
                            "cooldown_remaining_s", 0.0
                        ),
                        "avg_latency_ms": h_entry.get("avg_latency_ms"),
                        "requests": k_usage.get("requests", 0),
                        "failed_requests": k_usage.get("failed_requests", 0),
                        "input_tokens": k_usage.get("input_tokens", 0),
                        "output_tokens": k_usage.get("output_tokens", 0),
                        "estimated_cost_usd": k_usage.get("estimated_cost_usd", 0.0),
                        "quota_source": source
                        or (
                            "rate_limit_headers"
                            if h_entry.get("remaining_requests") is not None
                            else "estimated_usage"
                        ),
                        "quota_scope": q_scope,
                        "limit_usd": lim if isinstance(lim, (int, float)) else None,
                        "remaining_usd": rem if isinstance(rem, (int, float)) else None,
                        "last_synced_at": synced_at
                        if isinstance(synced_at, (int, float))
                        else None,
                    }
                )

            avg_headroom = (
                round(sum(p_headrooms) / len(p_headrooms), 1) if p_headrooms else 100.0
            )
            provider_cards.append(
                {
                    "provider_id": pid,
                    "configured_keys": key_total,
                    "status": p_status,
                    "headroom_pct": avg_headroom,
                    "requests": p_reqs,
                    "failed_requests": p_fail,
                    "input_tokens": p_in,
                    "output_tokens": p_out,
                    "estimated_cost_usd": round(p_cost, 6),
                    "quota_source": p_quota_source,
                    "limit_usd": round(p_limit_usd, 4)
                    if p_limit_usd is not None
                    else None,
                    "remaining_usd": round(p_rem_usd, 4)
                    if p_rem_usd is not None
                    else None,
                    "used_usd": round(p_used_usd, 4)
                    if p_used_usd is not None
                    else None,
                    "last_synced_at": p_last_sync,
                }
            )

        usage_pct = (
            round((total_used_usd / total_limit_usd) * 100.0, 1)
            if total_limit_usd > 0
            else None
        )
        all_headrooms = [
            float(r["headroom_pct"])
            for r in key_rows
            if isinstance(r, dict) and isinstance(r.get("headroom_pct"), (int, float))
        ]
        pooled_headroom = (
            round(sum(all_headrooms) / len(all_headrooms), 1)
            if all_headrooms
            else 100.0
        )

        model_rows: list[JsonValue] = []
        for mref, mb in sorted(
            models_copy.items(),
            key=lambda kv: (
                int(kv[1]["requests"]) if isinstance(kv[1].get("requests"), int) else 0
            ),
            reverse=True,
        ):
            model_rows.append({"model": mref, **mb})

        live_alerts: list[JsonValue] = []
        for slot, h_entry in sorted(health_by_slot.items()):
            h_status = str(h_entry.get("status", "healthy"))
            pid_part, _, knum_part = slot.partition(":")
            knum_label = knum_part or "1"
            pid_label = (
                f"custom · {pid_part[7:13]}"
                if pid_part.startswith("custom_") and len(pid_part) > 13
                else pid_part
            )
            if h_status == "auth_quarantined":
                live_alerts.append(
                    {
                        "type": "auth_failure",
                        "target": slot,
                        "severity": "error",
                        "message": f"{pid_label} key #{knum_label} authentication failed and is quarantined.",
                    }
                )
            elif h_status == "cooling":
                rem_raw = h_entry.get("cooldown_remaining_s")
                rem = round(float(rem_raw), 1) if isinstance(rem_raw, (int, float)) else 0.0
                if rem > 0:
                    live_alerts.append(
                        {
                            "type": "rate_limit",
                            "target": slot,
                            "severity": "warn",
                            "message": f"{pid_label} key #{knum_label} hit rate limit; cooling down ({rem}s).",
                        }
                    )
            else:
                hr_raw = h_entry.get("headroom_pct")
                if isinstance(hr_raw, (int, float)) and float(hr_raw) <= 20.0:
                    live_alerts.append(
                        {
                            "type": "low_quota",
                            "target": slot,
                            "severity": "warn",
                            "message": f"{pid_label} key #{knum_label} headroom is low ({round(float(hr_raw), 1)}%).",
                        }
                    )

        return {
            "summary": {
                "measurable_usd_providers": measurable_usd_providers,
                "total_limit_usd": (
                    round(total_limit_usd, 4) if measurable_usd_providers else None
                ),
                "total_used_usd": (
                    round(total_used_usd, 4) if measurable_usd_providers else None
                ),
                "total_remaining_usd": (
                    round(total_remaining_usd, 4) if measurable_usd_providers else None
                ),
                "quota_usage_pct": usage_pct,
                "pooled_headroom_pct": pooled_headroom,
                "total_requests": total_requests,
                "failed_requests": total_failed,
                "total_input_tokens": total_input_tokens,
                "total_output_tokens": total_output_tokens,
                "estimated_cost_usd": round(total_estimated_cost, 6),
                "cost_estimated": True,
                "configured_keys_total": sum(configured_key_counts.values()),
                "healthy_keys": health_snap.get("healthy_keys", 0),
                "cooling_keys": health_snap.get("cooling_keys", 0),
            },
            "providers": provider_cards,
            "keys": key_rows,
            "models": model_rows[:30],
            "daily": [{"date": k, **v} for k, v in daily_copy.items()],
            "monthly": [{"month": k, **v} for k, v in monthly_copy.items()],
            "alerts": live_alerts,
        }


_GLOBAL_QUOTA_TRACKER = QuotaUsageTracker()


def global_quota_tracker() -> QuotaUsageTracker:
    """Return the process-wide quota and usage tracker singleton."""
    return _GLOBAL_QUOTA_TRACKER

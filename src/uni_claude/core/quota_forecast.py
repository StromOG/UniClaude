"""Daily quota exhaustion forecasting and low-balance warning computation."""

from datetime import UTC, datetime, timedelta

from uni_claude.core.json_types import JsonObject, JsonValue

LOW_BALANCE_THRESHOLD = 0.10
LOW_BALANCE_ABSOLUTE = 20
LOW_BALANCE_ABSOLUTE_MIN_LIMIT = 200
RATE_OBSERVATION_WINDOW_MINUTES = 10


def compute_provider_forecast(
    *,
    provider_id: str,
    used: int | None,
    remaining: int | None,
    limit: int | None,
    recent_requests: int = 0,
    reset_at_iso: str | None = None,
    now: datetime | None = None,
) -> JsonObject:
    """Return exhaustion forecast and low-balance signal for one provider pool."""
    cur_now = now or datetime.now(UTC)
    remaining_pct: float | None = None
    if remaining is not None and limit is not None and limit > 0:
        remaining_pct = round(max(0.0, min(100.0, (remaining / limit) * 100.0)), 1)

    low_balance = False
    if remaining is not None and (
        (
            limit is not None
            and limit > 0
            and (remaining / limit) < LOW_BALANCE_THRESHOLD
        )
        or (
            limit is not None
            and limit >= LOW_BALANCE_ABSOLUTE_MIN_LIMIT
            and remaining < LOW_BALANCE_ABSOLUTE
        )
    ):
        low_balance = True

    seconds_until_reset: int | None = None
    reset_dt: datetime | None = None
    if isinstance(reset_at_iso, str) and reset_at_iso.strip():
        try:
            reset_dt = datetime.fromisoformat(reset_at_iso.replace("Z", "+00:00"))
            delta = (reset_dt - cur_now).total_seconds()
            if delta > 0:
                seconds_until_reset = int(delta)
        except ValueError:
            reset_dt = None

    rate_per_min: float | None = None
    if recent_requests >= 3:
        rate_per_min = round(
            recent_requests / float(RATE_OBSERVATION_WINDOW_MINUTES), 2
        )

    exhaustion_at: str | None = None
    if (
        remaining is not None
        and remaining >= 0
        and rate_per_min is not None
        and rate_per_min > 0
    ):
        mins_left = remaining / rate_per_min
        eta = cur_now + timedelta(minutes=mins_left)
        if reset_dt is None or eta < reset_dt:
            exhaustion_at = eta.replace(microsecond=0).isoformat()

    entry: dict[str, JsonValue] = {
        "provider_id": provider_id,
        "used": used,
        "remaining": remaining,
        "limit": limit,
        "remaining_pct": remaining_pct,
        "low_balance": low_balance,
        "reset_at": reset_at_iso,
        "seconds_until_reset": seconds_until_reset,
        "rate_per_min": rate_per_min,
        "estimated_exhaustion_at": exhaustion_at,
    }
    return entry

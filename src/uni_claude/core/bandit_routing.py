"""Convex-combination bandit scoring, key selection policies, and peak-hours shifting."""

import contextlib
import threading
from dataclasses import dataclass
from datetime import UTC, datetime
from enum import StrEnum

from uni_claude.core.json_types import JsonObject, JsonValue


class BanditPreset(StrEnum):
    """Named convex weight presets summing to 1.0."""

    BALANCED = "balanced"
    SMARTEST = "smartest"
    FASTEST = "fastest"
    RELIABLE = "reliable"
    CUSTOM = "custom"


class KeySelectionPolicy(StrEnum):
    """How Uni-Claude picks among multiple healthy keys of one provider."""

    AUTO = "auto"
    LEAST_REMAINING = "least-remaining"
    ROUND_ROBIN = "round-robin"


@dataclass(frozen=True, slots=True)
class RoutingWeights:
    """Normalized convex weights (reliability + speed + intelligence == 1.0)."""

    reliability: float
    speed: float
    intelligence: float

    def normalized(self) -> RoutingWeights:
        r = max(0.0, self.reliability)
        s = max(0.0, self.speed)
        i = max(0.0, self.intelligence)
        total = r + s + i
        if total <= 0.0:
            return BANDIT_PRESETS[BanditPreset.BALANCED]
        return RoutingWeights(
            reliability=round(r / total, 4),
            speed=round(s / total, 4),
            intelligence=round(i / total, 4),
        )

    def to_json(self) -> JsonObject:
        return {
            "reliability": self.reliability,
            "speed": self.speed,
            "intelligence": self.intelligence,
        }


BANDIT_PRESETS: dict[BanditPreset, RoutingWeights] = {
    BanditPreset.BALANCED: RoutingWeights(
        reliability=0.50, speed=0.25, intelligence=0.25
    ),
    BanditPreset.SMARTEST: RoutingWeights(
        reliability=0.35, speed=0.10, intelligence=0.55
    ),
    BanditPreset.FASTEST: RoutingWeights(
        reliability=0.35, speed=0.55, intelligence=0.10
    ),
    BanditPreset.RELIABLE: RoutingWeights(
        reliability=0.70, speed=0.15, intelligence=0.15
    ),
}

PEAK_SPEED_TO_RELIABILITY = 0.60


@dataclass(frozen=True, slots=True)
class PeakHoursConfig:
    """Shift speed weight onto reliability during congested UTC hour windows."""

    enabled: bool = False
    start_hour: int = 18
    end_hour: int = 6

    def is_active(self, *, utc_hour: int | None = None) -> bool:
        if not self.enabled:
            return False
        hour = datetime.now(UTC).hour if utc_hour is None else (utc_hour % 24)
        start = self.start_hour % 24
        end = self.end_hour % 24
        if start == end:
            return True
        if start < end:
            return start <= hour < end
        return hour >= start or hour < end

    def to_json(self) -> JsonObject:
        return {
            "enabled": self.enabled,
            "start_hour": self.start_hour,
            "end_hour": self.end_hour,
            "active_now": self.is_active(),
        }


def apply_peak_shift(
    weights: RoutingWeights, peak: PeakHoursConfig, *, utc_hour: int | None = None
) -> RoutingWeights:
    """Move part of speed weight onto reliability while inside peak hours."""
    norm = weights.normalized()
    if not peak.is_active(utc_hour=utc_hour):
        return norm
    moved = norm.speed * PEAK_SPEED_TO_RELIABILITY
    return RoutingWeights(
        reliability=round(norm.reliability + moved, 4),
        speed=round(norm.speed - moved, 4),
        intelligence=norm.intelligence,
    )


def score_candidate(
    *,
    reliability: float,
    speed: float,
    intelligence: float,
    headroom_factor: float = 1.0,
    rate_limit_factor: float = 1.0,
    weights: RoutingWeights | None = None,
) -> JsonObject:
    """Compute effective bandit score in [0, 1] with headroom & rate-limit guardrails."""
    w = (weights or BANDIT_PRESETS[BanditPreset.BALANCED]).normalized()
    rel = max(0.0, min(1.0, reliability))
    spd = max(0.0, min(1.0, speed))
    intel = max(0.0, min(1.0, intelligence))
    hr = max(0.05, min(1.0, headroom_factor))
    rl = max(0.05, min(1.0, rate_limit_factor))
    base = w.reliability * rel + w.speed * spd + w.intelligence * intel
    effective = base * hr * rl
    return {
        "base": round(base, 4),
        "effective": round(effective, 4),
        "reliability": round(rel, 4),
        "speed": round(spd, 4),
        "intelligence": round(intel, 4),
        "headroom_factor": round(hr, 4),
        "rate_limit_factor": round(rl, 4),
    }


class BanditRoutingConfigStore:
    """Thread-safe runtime store for bandit preset, custom weights, key policy, and peak hours."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._preset: BanditPreset = BanditPreset.BALANCED
        self._weights: RoutingWeights = BANDIT_PRESETS[BanditPreset.BALANCED]
        self._key_policy: KeySelectionPolicy = KeySelectionPolicy.AUTO
        self._peak_hours: PeakHoursConfig = PeakHoursConfig()
        self._rr_counters: dict[str, int] = {}

    def snapshot(self) -> JsonObject:
        with self._lock:
            effective = apply_peak_shift(self._weights, self._peak_hours)
            return {
                "preset": self._preset.value,
                "weights": self._weights.to_json(),
                "effective_weights": effective.to_json(),
                "key_selection_policy": self._key_policy.value,
                "peak_hours": self._peak_hours.to_json(),
                "presets": {p.value: w.to_json() for p, w in BANDIT_PRESETS.items()},
            }

    def effective_weights(self) -> RoutingWeights:
        with self._lock:
            return apply_peak_shift(self._weights, self._peak_hours)

    def key_policy(self) -> KeySelectionPolicy:
        with self._lock:
            return self._key_policy

    def next_round_robin_index(self, provider_id: str, key_count: int) -> int:
        if key_count <= 1:
            return 0
        with self._lock:
            cur = self._rr_counters.get(provider_id, 0)
            self._rr_counters[provider_id] = (cur + 1) % key_count
            return cur % key_count

    def update(self, patch: JsonObject) -> JsonObject:
        with self._lock:
            preset_raw: JsonValue = patch.get("preset")
            if isinstance(preset_raw, str):
                try:
                    preset = BanditPreset(preset_raw.strip().lower())
                    self._preset = preset
                    if preset in BANDIT_PRESETS:
                        self._weights = BANDIT_PRESETS[preset]
                except ValueError:
                    pass

            weights_raw: JsonValue = patch.get("weights")
            if isinstance(weights_raw, dict):
                r = weights_raw.get("reliability")
                s = weights_raw.get("speed")
                i = weights_raw.get("intelligence")
                if (
                    isinstance(r, int | float)
                    and isinstance(s, int | float)
                    and isinstance(i, int | float)
                ):
                    self._weights = RoutingWeights(
                        reliability=float(r), speed=float(s), intelligence=float(i)
                    ).normalized()
                    self._preset = BanditPreset.CUSTOM

            kp_raw: JsonValue = patch.get("key_selection_policy")
            if isinstance(kp_raw, str):
                with contextlib.suppress(ValueError):
                    self._key_policy = KeySelectionPolicy(kp_raw.strip().lower())

            peak_raw: JsonValue = patch.get("peak_hours")
            if isinstance(peak_raw, dict):
                en = peak_raw.get("enabled")
                sh = peak_raw.get("start_hour")
                eh = peak_raw.get("end_hour")
                self._peak_hours = PeakHoursConfig(
                    enabled=en if isinstance(en, bool) else self._peak_hours.enabled,
                    start_hour=(
                        int(sh) % 24
                        if isinstance(sh, int)
                        else self._peak_hours.start_hour
                    ),
                    end_hour=(
                        int(eh) % 24
                        if isinstance(eh, int)
                        else self._peak_hours.end_hour
                    ),
                )
            return self.snapshot()


_GLOBAL_BANDIT_STORE = BanditRoutingConfigStore()


def global_bandit_store() -> BanditRoutingConfigStore:
    """Return the process-wide bandit routing config store."""
    return _GLOBAL_BANDIT_STORE

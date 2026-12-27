"""Opt-in exact-match LRU response cache to eliminate duplicate token spend."""

import hashlib
import json
import threading
import time
from collections import OrderedDict
from dataclasses import dataclass

from uni_claude.core.json_types import JsonObject, JsonValue


@dataclass(frozen=True, slots=True)
class CacheEntry:
    """Cached completion response with expiry and attribution metadata."""

    payload: JsonObject
    created_at: float
    expires_at: float
    provider_id: str
    model_id: str
    saved_tokens: int


def make_cache_key(
    *,
    messages: object,
    model: str = "",
    temperature: float | None = None,
    system: object = None,
) -> str:
    """Build deterministic SHA-256 hash for exact-match request caching."""
    canonical = json.dumps(
        {
            "messages": messages,
            "model": model,
            "temperature": temperature,
            "system": system,
        },
        sort_keys=True,
        ensure_ascii=False,
        default=str,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


class ExactResponseCache:
    """Bounded in-memory LRU exact-match response cache with hit/miss accounting."""

    def __init__(
        self,
        *,
        enabled: bool = True,
        max_entries: int = 500,
        ttl_seconds: float = 3600.0,
        max_temperature: float = 1.0,
    ) -> None:
        self._lock = threading.RLock()
        self._enabled = enabled
        self._max_entries = max(10, max_entries)
        self._ttl_seconds = max(10.0, ttl_seconds)
        self._max_temperature = max(0.0, min(2.0, max_temperature))
        self._entries: OrderedDict[str, CacheEntry] = OrderedDict()
        self._hits = 0
        self._misses = 0
        self._tokens_saved = 0

    @property
    def enabled(self) -> bool:
        with self._lock:
            return self._enabled

    def configure(
        self,
        *,
        enabled: bool | None = None,
        ttl_seconds: float | None = None,
        max_entries: int | None = None,
        max_temperature: float | None = None,
    ) -> JsonObject:
        with self._lock:
            if enabled is not None:
                self._enabled = enabled
            if ttl_seconds is not None and ttl_seconds >= 10.0:
                self._ttl_seconds = float(ttl_seconds)
            if max_entries is not None and max_entries >= 10:
                self._max_entries = max_entries
                while len(self._entries) > self._max_entries:
                    self._entries.popitem(last=False)
            if max_temperature is not None:
                self._max_temperature = max(0.0, min(2.0, float(max_temperature)))
            return self.stats()

    def get(self, key: str, *, temperature: float | None = None) -> CacheEntry | None:
        with self._lock:
            if not self._enabled:
                return None
            if temperature is not None and temperature > self._max_temperature:
                self._misses += 1
                return None
            entry = self._entries.get(key)
            if entry is None:
                self._misses += 1
                return None
            if time.monotonic() >= entry.expires_at:
                del self._entries[key]
                self._misses += 1
                return None
            self._entries.move_to_end(key)
            self._hits += 1
            self._tokens_saved += entry.saved_tokens
            return entry

    def put(
        self,
        key: str,
        payload: JsonObject,
        *,
        provider_id: str,
        model_id: str,
        saved_tokens: int = 0,
        temperature: float | None = None,
    ) -> bool:
        with self._lock:
            if not self._enabled:
                return False
            if temperature is not None and temperature > self._max_temperature:
                return False
            now = time.monotonic()
            self._entries[key] = CacheEntry(
                payload=payload,
                created_at=now,
                expires_at=now + self._ttl_seconds,
                provider_id=provider_id,
                model_id=model_id,
                saved_tokens=max(0, saved_tokens),
            )
            self._entries.move_to_end(key)
            while len(self._entries) > self._max_entries:
                self._entries.popitem(last=False)
            return True

    def clear(self) -> int:
        with self._lock:
            count = len(self._entries)
            self._entries.clear()
            return count

    def stats(self) -> JsonObject:
        with self._lock:
            now = time.monotonic()
            expired = [k for k, v in self._entries.items() if now >= v.expires_at]
            for k in expired:
                del self._entries[k]
            total = self._hits + self._misses
            hit_rate = round((self._hits / total) * 100.0, 1) if total > 0 else 0.0
            out: dict[str, JsonValue] = {
                "enabled": self._enabled,
                "entries": len(self._entries),
                "max_entries": self._max_entries,
                "ttl_seconds": int(self._ttl_seconds),
                "max_temperature": self._max_temperature,
                "hits": self._hits,
                "misses": self._misses,
                "hit_rate_pct": hit_rate,
                "tokens_saved": self._tokens_saved,
            }
            return out


_GLOBAL_RESPONSE_CACHE = ExactResponseCache()


def global_response_cache() -> ExactResponseCache:
    """Return the process-wide exact-match response cache."""
    return _GLOBAL_RESPONSE_CACHE

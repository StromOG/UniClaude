# Pooled Quota Visualizer & Intelligent Routing

## Multi-Key & Multi-Provider Quota Aggregation

Implemented across [`src/uni_claude/core/quota_tracker.py`](../src/uni_claude/core/quota_tracker.py) and [`src/uni_claude/providers/quota_sync.py`](../src/uni_claude/providers/quota_sync.py).

### Live Usage Tracking
- Every inference response and SSE completion passing through [`src/uni_claude/api/request_outcomes.py`](../src/uni_claude/api/request_outcomes.py) records:
  - Provider ID, 1-based API key index, and model ID
  - Extracted `input_tokens` and `output_tokens`
  - HTTP / failure classification and UTC date/month buckets
  - Estimated USD cost computed from `_MODEL_PRICE_PER_MTOK` (always tagged as an **estimate**)

### Official Balance Sync vs. Estimated Usage
When `/uni-quota sync`, `/uni-sync`, `uni quota sync`, or **Admin -> Quota & Usage -> Sync** runs, Uni-Claude queries official credit/balance endpoints where supported:

| Provider | Endpoint Queried | Scope Detection |
| --- | --- | --- |
| **OpenRouter** | `/api/v1/key` + fallback `/api/v1/credits` | `key` (per-key spend limit) or `account` (shared account credits) |
| **DeepSeek** | `/user/balance` | `account` |
| **SiliconFlow** | `/v1/user/info` | `account` |
| **All other providers** | Response rate-limit headers + local request tracker | Marked `rate_limit_headers` / `estimated_usage`; remaining balance is **never invented** |

### Shared-Account Deduplication
When multiple configured API keys belong to the same `(provider_id, account_id)` with `quota_scope == "account"`, `pooled_report()` groups them under one account balance tuple so pooled totals (`pooled_limit_usd`, `pooled_remaining_usd`, `pooled_used_usd`) are **never double-counted** across N keys on the same account.

### Alert Deduplication & Cooldowns
`evaluate_health_alerts()` inspects per-key rate-limit headroom, auth quarantines, and low-quota percentages against `low_quota_threshold_pct` (default adjustable via `/uni-alerts` or Web UI) and suppresses repeat alerts during `alert_cooldown_seconds`.

---

## Intelligent Model Routing & Failover

### Routing Profiles (`/uni-profile` & Quota Tab)

| Profile | Maps to Core Strategy | Intended Priority |
| --- | --- | --- |
| `fast` | `headroom_first` | Lowest saturation & latency headroom first |
| `smart` | `quality_first` | Highest model capability / tier quality first |
| `balanced` | `balanced` | Weighted blend of quality, headroom, and latency |
| `economy` | `free_first` | Zero-cost / free-tier providers first |
| `custom` | User-configured settings | Respects manual `MODEL` + ordered fallback chain |

### Multi-Key Rotation & Preemptive Failover
Configured in [`src/uni_claude/core/smart_routing.py`](../src/uni_claude/core/smart_routing.py) and editable in **Admin -> Model Config**:
- Tracks live per-key rate-limit headers, consecutive errors, circuit breaker state, and cooldown expiry.
- Automatically rotates across keys in the active provider pool (`smart_auto_key_rotation`) before tripping `smart_preemptive_headroom_pct`.
- Supports ordered **Fallback Models** and cross-provider failover (`smart_cross_provider_failover`) so work continues smoothly across transient `429` / `5xx` errors while preserving model compatibility rules.
- Manual switches via `/um <target>` always respect explicit user choice and explain resolution paths instead of silently downgrading.

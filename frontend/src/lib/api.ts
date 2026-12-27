export type JsonPrimitive = string | number | boolean | null
export type JsonValue = JsonPrimitive | JsonObject | JsonValue[]
export interface JsonObject {
  [key: string]: JsonValue
}

export async function apiFetch<T = JsonObject>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const headers = new Headers(init?.headers)
  if (init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }
  const res = await fetch(url, { ...init, headers, cache: 'no-store' })
  if (!res.ok) {
    let detail = `${res.status} ${res.statusText}`
    try {
      const data = (await res.json()) as { detail?: unknown; error?: unknown; message?: unknown }
      if (typeof data?.detail === 'string') detail = data.detail
      else if (typeof data?.error === 'string') detail = data.error
      else if (
        data?.error &&
        typeof data.error === 'object' &&
        typeof (data.error as { message?: unknown }).message === 'string'
      ) {
        detail = (data.error as { message: string }).message
      } else if (typeof data?.message === 'string') {
        detail = data.message
      }
    } catch {
      /* ignore non-JSON error body */
    }
    throw new Error(detail)
  }
  const contentType = res.headers.get('content-type') || ''
  if (contentType.includes('application/json')) {
    return (await res.json()) as T
  }
  return (await res.text()) as unknown as T
}

export interface ApiKeyListValue {
  revision: string | null
  entries: Array<{ reference: number }>
}

export interface AdminField {
  key: string
  label: string
  section: string
  value: string | number | boolean | null | ApiKeyListValue
  default?: string
  type?: string
  secret?: boolean
  sensitive?: boolean
  configured?: boolean
  is_set?: boolean
  masked?: string
  description?: string
  options?: Array<string | { value: string; label: string }>
  placeholder?: string
  provider_id?: string
  advanced?: boolean
  requires_restart?: boolean
  restart_required?: boolean
  restart?: boolean
}

export interface ProviderStatusEntry {
  provider_id: string
  display_name?: string
  name?: string
  website_url?: string
  logo_filename?: string
  kind?: string
  status?: string
  label?: string
  configuration_keys?: string[]
  missing_configuration_keys?: string[]
  settings_keys?: string[]
  configured?: boolean
  key_count?: number
  api_key_count?: number
  is_local?: boolean
  local?: boolean
  connected?: boolean
  error?: string | null
  base_url?: string
  wire_api?: string
}

export interface CustomProviderEntry {
  provider_id: string
  display_name?: string
  base_url: string
  api_type?: string
  wire_api?: string
  api_keys_count?: number
  has_api_key?: boolean
  default_model?: string
  api_format?: string
  model_ids?: string[]
  reasoning_format?: string
}

export interface AdminConfigResponse {
  sections: Array<{ id: string; label: string; description?: string; icon?: string }>
  fields: AdminField[]
  paths?: Record<string, string>
  provider_status: ProviderStatusEntry[] | Record<string, ProviderStatusEntry>
  custom_providers: CustomProviderEntry[]
  custom_providers_locked?: boolean
  custom_reasoning_formats?: string[]
}

export function normalizeProviderStatus(
  raw?: ProviderStatusEntry[] | Record<string, ProviderStatusEntry>,
): ProviderStatusEntry[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  return Object.entries(raw).map(([id, entry]) => ({ ...entry, provider_id: entry.provider_id || id }))
}

export interface AdminStatusResponse {
  status: string
  instance_id?: string
  host: string
  port: number
  model: string
  provider: string
  pending_fields?: string[]
  provider_status?: Record<string, ProviderStatusEntry>
  cached_models?: Record<string, number> | number
  startup?: Record<string, unknown>
}

export interface AdminModelsResponse {
  models: string[]
  model_labels?: Record<string, string>
  failed_providers?: Record<string, string>
}

export interface QuotaSummary {
  measurable_usd_providers?: number
  total_limit_usd: number | null
  total_used_usd: number | null
  total_remaining_usd: number | null
  quota_usage_pct: number | null
  pooled_headroom_pct: number | null
  total_requests: number
  failed_requests: number
  total_input_tokens: number
  total_output_tokens: number
  estimated_cost_usd: number
  cost_estimated?: boolean
  configured_keys_total: number
  healthy_keys: number
  cooling_keys: number
}

export interface QuotaProviderRow {
  provider_id: string
  display_name?: string
  configured_keys?: number
  key_count?: number
  healthy_keys?: number
  cooling_keys?: number
  requests?: number
  failed_requests?: number
  input_tokens?: number
  output_tokens?: number
  estimated_cost_usd?: number
  limit_usd?: number | null
  used_usd?: number | null
  remaining_usd?: number | null
  headroom_pct?: number | null
  status?: string
  last_sync_at?: string | null
  quota_source?: string
  reset_at?: string | null
}

export interface QuotaKeyRow {
  provider_id: string
  key_id?: string
  masked_key?: string
  label?: string
  status?: string
  requests?: number
  failed_requests?: number
  input_tokens?: number
  output_tokens?: number
  cooldown_remaining_s?: number
  last_error?: string | null
}

export interface QuotaModelRow {
  model: string
  provider_id?: string
  requests?: number
  failed_requests?: number
  input_tokens?: number
  output_tokens?: number
  estimated_cost_usd?: number
  avg_latency_ms?: number
}

export interface QuotaBucketRow {
  bucket?: string
  date?: string
  label?: string
  requests?: number
  failed_requests?: number
  input_tokens?: number
  output_tokens?: number
  estimated_cost_usd?: number
}

export interface QuotaReportResponse {
  summary: QuotaSummary
  providers: QuotaProviderRow[]
  keys: QuotaKeyRow[]
  models: QuotaModelRow[]
  daily: QuotaBucketRow[]
  monthly: QuotaBucketRow[]
  alerts: Array<{ level?: string; severity?: string; message: string; provider_id?: string }>
}

export interface BanditWeightsResponse {
  preset: string
  weights: { reliability: number; speed: number; intelligence: number }
  effective_weights: { reliability: number; speed: number; intelligence: number }
  key_selection_policy: string
  peak_hours: { enabled: boolean; start_hour: number; end_hour: number; active_now: boolean }
  presets: Record<string, { reliability: number; speed: number; intelligence: number }>
}

export interface RoutingHealthResponse {
  strategy: string
  auto_key_rotation: boolean
  cross_provider_failover: boolean
  preemptive_headroom_pct: number
  circuit_breaker_threshold: number
  key_cooldown_seconds: number
  max_failover_hops: number
  configured_key_counts: Record<string, number>
  active_route_chain: string[]
  telemetry: Array<Record<string, unknown>>
}

export interface CacheStatsResponse {
  enabled: boolean
  entries: number
  max_entries: number
  ttl_seconds: number
  max_temperature: number
  hits: number
  misses: number
  hit_rate_pct: number
  tokens_saved: number
}

export interface FreeTierProvider {
  provider_id: string
  display_name: string
  monthly_tokens_millions: number
  rpm_hint: string
  keyless: boolean
  signup_url: string
  highlights: string
  configured?: boolean
  notes?: string
}

export interface FreeTierResponse {
  total_catalog_providers: number
  configured_free_providers: number
  total_catalog_monthly_tokens_millions: number
  active_monthly_tokens_millions: number
  keyless_count: number
  providers: FreeTierProvider[]
}

export interface ForecastProviderRow {
  provider_id: string
  used: number | null
  remaining: number | null
  limit: number | null
  remaining_pct: number | null
  low_balance: boolean
  reset_at: string | null
  seconds_until_reset: number | null
  rate_per_min: number | null
  estimated_exhaustion_at: string | null
}

export interface ForecastResponse {
  low_balance_count: number
  providers: ForecastProviderRow[]
}

export interface DiagnosticsSummaryResponse {
  version: string
  instance_id: string
  status: string
  pid: number
  started_at: string
  uptime_seconds: number
  host: string
  port: number
  admin_url: string
  model: string
  provider: string
  providers_total: number
  providers_configured: number
  custom_providers: number
  pending_fields: string[]
  cached_models_total: number
  cached_providers: string[]
  active_leases: number
  generation_id: number
  catalog_revision: number
  paths?: Record<string, string>
  messaging?: Record<string, unknown>
  code?: Record<string, unknown>
}

export interface LogEntry {
  timestamp: string
  level: string
  message: string
  module?: string
  request_id?: string
  provider?: string
  model?: string
}

export interface LogsResponse {
  path: string
  exists: boolean
  entries: LogEntry[]
  total_matched: number
}

export interface AutostartResponse {
  autostart_on_login: boolean
  background_mode: 'silent' | 'tray' | 'terminal' | string
  proxy_inline_commands: boolean
  shims_dir: string
  shims_in_path: boolean
  shims_in_user_path: boolean
  shims_in_process_path: boolean
  login_entry_configured: boolean
  login_target: string
  vbs_ready: boolean
  pythonw_available: boolean
  server_running: boolean
  server_pid: number | null
  server_url: string
  installed_shims: string[]
  harnesses: Record<string, boolean>
  harness_bins: Record<string, string | null>
}

export interface ClaudeCommandsInfo {
  commands_dir: string
  installed_count: number
  total_count: number
  commands_installed: boolean
  claude_code_mcp_connected: boolean
  claude_desktop_mcp_connected: boolean
  claude_desktop_available: boolean
}

export interface EcosystemSnapshot {
  aliases: Record<string, string>
  command_aliases: Record<string, string>
  default_alias: string
  previous_model: string | null
  pinned_models: string[]
  favorite_models: string[]
  recent_models: string[]
  routing_profile: string
  active_model: string
  alerts_enabled: boolean
  low_quota_threshold_pct: number
  proxy_inline_commands: boolean
  background_mode: string
  autostart_on_login: boolean
  autostart_harnesses: Record<string, boolean>
}

export interface SmartDetectResponse {
  matched?: boolean
  recognized?: boolean
  ambiguous?: boolean
  masked_preview?: string
  provider_id?: string
  display_name?: string
  confidence?: number
  candidates?: Array<{
    provider_id: string
    display_name: string
    confidence: string | number
    reason?: string
    recommended_model?: string
  }>
}

export interface FusionDraft {
  model: string
  provider?: string
  ok: boolean
  text?: string
  error?: string
  latency_ms?: number
}

export interface FusionResponse {
  ok: boolean
  error?: string
  synthesized?: string
  judge?: string
  judge_model?: string
  panel_count?: number
  succeeded_count?: number
  drafts?: FusionDraft[]
  total_latency_ms?: number
}

export function formatCompactNumber(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '0'
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(2)}B`
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`
  return String(Math.round(n))
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '—'
  const s = Math.floor(seconds)
  const d = Math.floor(s / 86400)
  const h = Math.floor((s % 86400) / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  if (m > 0) return `${m}m ${s % 60}s`
  return `${s}s`
}

export function providerSlugFromModel(modelRef: string): string {
  if (!modelRef) return ''
  const idx = modelRef.indexOf('/')
  return idx > 0 ? modelRef.slice(0, idx) : ''
}

export function displayModelName(modelRef: string): string {
  const idx = modelRef.indexOf('/')
  return idx > 0 ? modelRef.slice(idx + 1) : modelRef
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      document.body.removeChild(ta)
      return ok
    } catch {
      return false
    }
  }
}

export interface ChatStreamOptions {
  model: string
  messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>
  temperature?: number
  max_tokens?: number
  signal?: AbortSignal
  onDelta: (delta: string, reasoningDelta?: string) => void
  onMeta?: (meta: { model?: string; commandHeader?: string | null; cacheHit?: boolean }) => void
}

export async function streamChatCompletion(opts: ChatStreamOptions): Promise<{
  content: string
  reasoning: string
  latencyMs: number
  model?: string
  cacheHit: boolean
}> {
  const start = performance.now()
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: true,
  }
  if (typeof opts.temperature === 'number') body.temperature = opts.temperature
  if (typeof opts.max_tokens === 'number' && opts.max_tokens > 0) body.max_tokens = opts.max_tokens

  const res = await fetch('/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: opts.signal,
  })
  if (!res.ok) {
    let msg = `${res.status} ${res.statusText}`
    try {
      const err = (await res.json()) as { error?: { message?: string }; detail?: string }
      msg = err.error?.message || err.detail || msg
    } catch {
      /* ignore */
    }
    throw new Error(msg)
  }

  const commandHeader = res.headers.get('x-uni-claude-command')
  const cacheHit = res.headers.get('x-uni-claude-cache') === 'HIT'
  const ctype = res.headers.get('content-type') || ''

  if (!ctype.includes('text/event-stream') || !res.body) {
    const data = (await res.json()) as {
      model?: string
      choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>
    }
    const content = data.choices?.[0]?.message?.content ?? ''
    const reasoning = data.choices?.[0]?.message?.reasoning_content ?? ''
    opts.onMeta?.({ model: data.model, commandHeader, cacheHit })
    opts.onDelta(content, reasoning || undefined)
    return {
      content,
      reasoning,
      latencyMs: Math.round(performance.now() - start),
      model: data.model,
      cacheHit,
    }
  }

  opts.onMeta?.({ commandHeader, cacheHit })
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  let content = ''
  let reasoning = ''
  let resolvedModel: string | undefined

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    for (const rawLine of lines) {
      const line = rawLine.trim()
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        const chunk = JSON.parse(payload) as {
          model?: string
          choices?: Array<{
            delta?: { content?: string; reasoning_content?: string; thinking?: string }
          }>
        }
        if (chunk.model && !resolvedModel) {
          resolvedModel = chunk.model
          opts.onMeta?.({ model: resolvedModel, commandHeader, cacheHit })
        }
        const delta = chunk.choices?.[0]?.delta
        const text = delta?.content ?? ''
        const think = delta?.reasoning_content ?? delta?.thinking ?? ''
        if (text || think) {
          content += text
          reasoning += think
          opts.onDelta(text, think || undefined)
        }
      } catch {
        /* skip malformed SSE chunk */
      }
    }
  }

  return {
    content,
    reasoning,
    latencyMs: Math.round(performance.now() - start),
    model: resolvedModel,
    cacheHit,
  }
}

export const RESTART_FLAG_KEY = 'uni-claude.just-restarted'

export async function waitForRestartAndReload(
  previousInstanceId?: string,
  maxWaitMs = 30_000,
): Promise<void> {
  const started = Date.now()
  let sawRestartBoundary = false
  try {
    localStorage.setItem(RESTART_FLAG_KEY, String(Date.now()))
  } catch {
    /* ignore */
  }
  await new Promise((r) => window.setTimeout(r, 600))

  while (Date.now() - started < maxWaitMs) {
    try {
      const res = await fetch('/admin/api/status', { cache: 'no-store' })
      if (res.ok) {
        const body = (await res.json()) as { instance_id?: string; status?: string }
        const changedInstance =
          Boolean(previousInstanceId) &&
          Boolean(body.instance_id) &&
          body.instance_id !== previousInstanceId
        if (changedInstance || sawRestartBoundary) {
          window.location.reload()
          return
        }
      } else {
        sawRestartBoundary = true
      }
    } catch {
      sawRestartBoundary = true
    }
    await new Promise((r) => window.setTimeout(r, 350))
  }
  window.location.reload()
}

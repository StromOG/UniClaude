import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react'
import {
  apiFetch,
  formatCompactNumber,
  normalizeProviderStatus,
  type AdminConfigResponse,
  type AdminField,
  type AdminStatusResponse,
  type ApiKeyListValue,
  type ProviderStatusEntry,
  type QuotaReportResponse,
  type SmartDetectResponse,
} from '@/lib/api'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import KeyReveal, { KeyInput } from '@/components/ui/key-reveal'
import { GlassSelect } from '@/components/ui/glass-select'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { CopyButton, EmptyState, PageHeader, ProviderLogo } from '@/components/shared'
import { cn } from '@/lib/utils'

type KeysTab = 'providers' | 'quota' | 'endpoint'
type MagpieKind = 'all' | 'vendor' | 'relay' | 'local' | 'subscription'

interface MagpiePresetMeta {
  provider_id: string
  display_name: string
  kind: Exclude<MagpieKind, 'all'>
  website_url: string
  credential_url: string
  default_base_url: string
  auth_kind: string
  disabled: boolean
}

interface MagpiePresetsResponse {
  providers: MagpiePresetMeta[]
  counts: Record<Exclude<MagpieKind, 'all'>, number>
}

const KIND_LABELS: Record<Exclude<MagpieKind, 'all'>, string> = {
  vendor: 'Vendor',
  relay: 'Relay',
  local: 'Local',
  subscription: 'Plan',
}

export default function KeysPage() {
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab] = useState<KeysTab>('providers')
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<MagpieKind>('all')
  const [onlyConfigured, setOnlyConfigured] = useState(false)
  const [smartOpen, setSmartOpen] = useState(false)
  const [editingProviderId, setEditingProviderId] = useState<string | null>(null)
  const [editTab, setEditTab] = useState<'easy' | 'advanced'>('easy')
  const [fieldDraft, setFieldDraft] = useState<Record<string, string>>({})

  // Smart key setup state
  const [pastedKey, setPastedKey] = useState('')
  const [detected, setDetected] = useState<SmartDetectResponse | null>(null)
  const [selectedProvider, setSelectedProvider] = useState('')
  const [setDefault, setSetDefault] = useState(false)
  const [addFallback, setAddFallback] = useState(true)
  const [enableSmartRouting, setEnableSmartRouting] = useState(true)
  const [crossProviderFailover, setCrossProviderFailover] = useState(true)
  const [assignTier, setAssignTier] = useState('')
  const [preemptiveHeadroom, setPreemptiveHeadroom] = useState(15)
  const [strategy, setStrategy] = useState('balanced')
  const [smartError, setSmartError] = useState('')
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null)

  const resetSmartModal = () => {
    setPastedKey('')
    setDetected(null)
    setSelectedProvider('')
    setSetDefault(false)
    setAddFallback(true)
    setEnableSmartRouting(true)
    setCrossProviderFailover(true)
    setAssignTier('')
    setPreemptiveHeadroom(15)
    setStrategy('balanced')
    setSmartError('')
  }

  const { data: cfg, isLoading } = useQuery<AdminConfigResponse>({
    queryKey: ['config'],
    queryFn: () => apiFetch('/admin/api/config'),
  })
  const { data: status } = useQuery<AdminStatusResponse>({
    queryKey: ['status'],
    queryFn: () => apiFetch('/admin/api/status'),
  })
  const { data: quota } = useQuery<QuotaReportResponse>({
    queryKey: ['quota'],
    queryFn: () => apiFetch('/admin/api/quota'),
    refetchInterval: 30_000,
  })
  const { data: disabledData } = useQuery<{ disabled_providers: string[] }>({
    queryKey: ['disabled-providers'],
    queryFn: () => apiFetch('/admin/api/providers/disabled'),
  })
  const disabledSet = useMemo(
    () => new Set(disabledData?.disabled_providers ?? []),
    [disabledData?.disabled_providers],
  )

  const toggleProvider = useMutation({
    mutationFn: ({ providerId, enabled }: { providerId: string; enabled: boolean }) =>
      apiFetch<{ provider_id: string; enabled: boolean; disabled_providers: string[] }>(
        `/admin/api/providers/${encodeURIComponent(providerId)}/toggle`,
        { method: 'POST', body: JSON.stringify({ enabled }) },
      ),
    onMutate: async ({ providerId, enabled }) => {
      await qc.cancelQueries({ queryKey: ['disabled-providers'] })
      const prev = qc.getQueryData<{ disabled_providers: string[] }>(['disabled-providers'])
      const curList = prev?.disabled_providers ?? []
      const nextList = enabled
        ? curList.filter((id) => id !== providerId)
        : Array.from(new Set([...curList, providerId])).sort()
      qc.setQueryData(['disabled-providers'], { disabled_providers: nextList })
      return { prev }
    },
    onSuccess: (res) => {
      qc.setQueryData(['disabled-providers'], { disabled_providers: res.disabled_providers })
      void qc.invalidateQueries({ queryKey: ['routing-health'] })
      void qc.invalidateQueries({ queryKey: ['models'] })
      void qc.invalidateQueries({ queryKey: ['free-tier'] })
      void qc.invalidateQueries({ queryKey: ['status'] })
      toast.success(
        `${res.provider_id} ${res.enabled ? 'enabled' : 'paused'}`,
        res.enabled ? 'Included in smart routing & failover.' : 'Temporarily skipped by router.',
      )
    },
    onError: (e, _vars, ctx) => {
      if (ctx?.prev) qc.setQueryData(['disabled-providers'], ctx.prev)
      toast.error(e instanceof Error ? e.message : String(e))
    },
  })

  useEffect(() => {
    const addParam = searchParams.get('add')
    if (addParam) {
      setEditingProviderId(addParam)
      setFieldDraft({})
      setEditTab('easy')
      setSearchParams(
        (prev) => {
          prev.delete('add')
          return prev
        },
        { replace: true },
      )
    }
  }, [searchParams, setSearchParams])

  const { data: magpiePresets } = useQuery<MagpiePresetsResponse>({
    queryKey: ['magpie-presets'],
    queryFn: () => apiFetch('/admin/api/magpie/presets'),
  })

  const presetById = useMemo(() => {
    const map = new Map<string, MagpiePresetMeta>()
    for (const item of magpiePresets?.providers ?? []) {
      map.set(item.provider_id, item)
    }
    return map
  }, [magpiePresets?.providers])

  const normalizedProviders = useMemo(
    () => normalizeProviderStatus(cfg?.provider_status),
    [cfg?.provider_status],
  )

  const isProviderConfigured = (p: ProviderStatusEntry) =>
    Boolean(p.configured || p.connected || p.status === 'configured' || p.status === 'connected')

  const providerList = useMemo(() => {
    const q = search.trim().toLowerCase()
    return normalizedProviders
      .filter((p) => {
        if (onlyConfigured && !isProviderConfigured(p)) return false
        if (kindFilter !== 'all') {
          const metaKind = presetById.get(p.provider_id)?.kind ?? (p.local || p.is_local ? 'local' : 'vendor')
          if (metaKind !== kindFilter) return false
        }
        if (!q) return true
        return (
          p.provider_id.toLowerCase().includes(q) ||
          (p.display_name || p.name || '').toLowerCase().includes(q)
        )
      })
      .sort((a, b) => {
        const ac = isProviderConfigured(a) ? 0 : 1
        const bc = isProviderConfigured(b) ? 0 : 1
        if (ac !== bc) return ac - bc
        return (a.display_name || a.name || a.provider_id).localeCompare(
          b.display_name || b.name || b.provider_id,
        )
      })
  }, [normalizedProviders, search, onlyConfigured, kindFilter, presetById])

  const editingInfo = useMemo(
    () => normalizedProviders.find((p) => p.provider_id === editingProviderId),
    [normalizedProviders, editingProviderId],
  )
  const editingCustom = useMemo(
    () => (cfg?.custom_providers ?? []).find((cp) => cp.provider_id === editingProviderId),
    [cfg?.custom_providers, editingProviderId],
  )

  const editingFields = useMemo<AdminField[]>(() => {
    if (!editingProviderId) return []
    const allowedKeys = new Set(editingInfo?.settings_keys ?? editingInfo?.configuration_keys ?? [])
    return (cfg?.fields ?? []).filter((f) => {
      if (allowedKeys.size > 0 && allowedKeys.has(f.key)) return true
      if (f.provider_id === editingProviderId) return true
      return f.key.toLowerCase().startsWith(`${editingProviderId.toLowerCase()}_`)
    })
  }, [cfg?.fields, editingProviderId, editingInfo])

  const visibleEditFields = editingFields.filter((f) =>
    editTab === 'easy' ? !f.advanced : Boolean(f.advanced),
  )
  const easyFields = visibleEditFields.length > 0 ? visibleEditFields : editingFields

  const detectKey = useMutation({
    mutationFn: (key: string) =>
      apiFetch<SmartDetectResponse>('/admin/api/keys/smart-detect', {
        method: 'POST',
        body: JSON.stringify({ api_key: key }),
      }),
    onSuccess: (res) => {
      setDetected(res)
      const top = res.candidates?.[0]?.provider_id
      if (top) setSelectedProvider(top)
    },
  })

  const isLikelyValidKey = (raw: string): { ok: boolean; reason?: string } => {
    const trimmed = raw.trim()
    if (!trimmed) return { ok: false, reason: 'Enter a non-empty API key.' }
    if (/\s/.test(trimmed)) return { ok: false, reason: 'API keys cannot contain spaces.' }
    if (trimmed.length < 12) return { ok: false, reason: 'API key is too short (minimum 12 characters).' }
    return { ok: true }
  }

  const setupSmartKey = useMutation({
    mutationFn: () => {
      const check = isLikelyValidKey(pastedKey)
      if (!check.ok) {
        return Promise.reject(new Error(check.reason || 'Invalid API key format.'))
      }
      setSmartError('')
      return apiFetch<{
        ok?: boolean
        applied?: boolean
        provider_id?: string
        message?: string
        error?: string
        recommended_model?: string
        verified?: boolean
      }>('/admin/api/keys/smart-setup', {
        method: 'POST',
        body: JSON.stringify({
          api_key: pastedKey.trim(),
          provider_id: selectedProvider || null,
          set_default_model: setDefault,
          enable_smart_routing: enableSmartRouting,
          strategy,
          assign_tier: assignTier || null,
          add_to_fallbacks: addFallback,
          cross_provider_failover: crossProviderFailover,
          preemptive_headroom_pct: preemptiveHeadroom,
        }),
      })
    },
    onSuccess: (res) => {
      if (res.applied === false || res.ok === false) {
        const msg = res.error || res.message || 'API key was rejected. Check the key and provider.'
        setSmartError(msg)
        toast.error('Key not configured', msg)
        return
      }
      const desc = res.recommended_model ? `Recommended: ${res.recommended_model}` : res.message
      toast.success(`Configured ${res.provider_id || selectedProvider || 'provider'}`, desc)
      setSmartOpen(false)
      resetSmartModal()
      void qc.invalidateQueries()
    },
    onError: (e) => {
      const msg = e instanceof Error ? e.message : String(e)
      setSmartError(msg)
      toast.error('Key not configured', msg)
    },
  })

  const saveProvider = useMutation({
    mutationFn: (rawValues: Record<string, unknown>) =>
      apiFetch('/admin/api/config/apply', {
        method: 'POST',
        body: JSON.stringify({ values: rawValues }),
      }),
    onSuccess: () => {
      toast.success('Provider settings saved')
      setFieldDraft({})
      setEditingProviderId(null)
      void qc.invalidateQueries()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const buildSavePayload = () => {
    const payload: Record<string, unknown> = {}
    for (const [key, raw] of Object.entries(fieldDraft)) {
      const field = editingFields.find((f) => f.key === key)
      if (field?.type === 'api_key_list') {
        const listVal = field.value as ApiKeyListValue | null
        const revision = listVal && typeof listVal === 'object' ? listVal.revision : null
        const keys = raw
          .split(/[\r\n,]+/)
          .map((s) => s.trim())
          .filter(Boolean)
        for (const k of keys) {
          const check = isLikelyValidKey(k)
          if (!check.ok) {
            toast.error('Invalid API key', check.reason || 'Check the key format before saving.')
            return null
          }
        }
        payload[key] = { revision, entries: keys.map((value) => ({ value })) }
      } else {
        payload[key] = raw
      }
    }
    return payload
  }

  const testProvider = useMutation({
    mutationFn: (providerId: string) => {
      setTestingProviderId(providerId)
      return apiFetch<{
        ok?: boolean
        latency_ms?: number
        error?: string
        message?: string
        models?: string[]
      }>(`/admin/api/providers/${encodeURIComponent(providerId)}/test`, {
        method: 'POST',
      })
    },
    onSuccess: (res, id) => {
      if (res.ok === false) {
        toast.error(`${id} check failed`, res.error || res.message || 'Provider rejected the request or is unreachable.')
        return
      }
      const modelCount = Array.isArray(res.models) ? res.models.length : 0
      const parts: string[] = []
      if (modelCount > 0) parts.push(`${modelCount} model${modelCount === 1 ? '' : 's'} ready`)
      if (res.latency_ms) parts.push(`${res.latency_ms}ms`)
      toast.success(`${id} is healthy`, parts.join(' · ') || 'API key verified.')
    },
    onError: (e, id) => toast.error(`${id} check failed`, e instanceof Error ? e.message : String(e)),
    onSettled: () => setTestingProviderId(null),
  })

  const resetHealth = useMutation({
    mutationFn: () => apiFetch('/admin/api/routing/reset-health', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['quota'] })
      void qc.invalidateQueries({ queryKey: ['routing-health'] })
      toast.success('Cleared key cooldowns and health alerts')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const syncQuota = useMutation({
    mutationFn: () => apiFetch('/admin/api/quota/sync', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['quota'] })
      toast.success('Synced provider quotas')
    },
  })

  const exportConfig = async () => {
    try {
      const data = await apiFetch('/admin/api/config/export?include_secrets=false')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `uni-claude-providers-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('Exported configuration')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const endpointBase = `${window.location.protocol}//${window.location.hostname}:${status?.port ?? 8082}`

  const pageHeader = (
    <PageHeader
      embedded
      title="Keys & Providers"
      description="Paste any API key for instant auto-setup, manage multi-key pools, and monitor quota signals."
      actions={
        <>
          <SegmentedControl
            value={tab}
            onValueChange={setTab}
            options={[
              { value: 'providers', label: 'Providers' },
              { value: 'quota', label: 'Quota Signals' },
              { value: 'endpoint', label: 'API Endpoint' },
            ]}
            ariaLabel="Keys tabs"
          />
          <Button variant="outline" size="sm" onClick={() => void exportConfig()}>
            <Download className="size-3.5" /> Export
          </Button>
          <Button size="sm" onClick={() => setSmartOpen(true)}>
            <Plus className="size-3.5" /> Smart Add Key
          </Button>
        </>
      }
    />
  )

  return (
    <div className="uc-page-enter space-y-6">
      {tab === 'providers' && (
        <div className="space-y-4">
          <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
            {pageHeader}
            <div className="space-y-3 px-6 py-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative min-w-60 flex-1">
                  <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search 70+ providers (vendor, relay, local, plan)…"
                    className="pl-8"
                  />
                </div>
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Switch checked={onlyConfigured} onCheckedChange={setOnlyConfigured} />
                  Configured only
                </label>
                <Badge variant="outline" className="font-mono text-xs">
                  {providerList.filter((p) => isProviderConfigured(p)).length} active / {providerList.length}
                </Badge>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'all', label: 'All', count: normalizedProviders.length },
                    { id: 'vendor', label: 'Vendors', count: magpiePresets?.counts?.vendor ?? 0 },
                    { id: 'relay', label: 'Relays & Gateways', count: magpiePresets?.counts?.relay ?? 0 },
                    { id: 'subscription', label: 'Coding Plans', count: magpiePresets?.counts?.subscription ?? 0 },
                    { id: 'local', label: 'Local', count: magpiePresets?.counts?.local ?? 0 },
                  ] as const
                ).map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setKindFilter(cat.id)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                      kindFilter === cat.id
                        ? 'border-primary/60 bg-primary/15 text-foreground'
                        : 'border-border/70 bg-muted/20 text-muted-foreground hover:border-foreground/25 hover:text-foreground',
                    )}
                  >
                    <span>{cat.label}</span>
                    <span className="font-mono text-[10px] opacity-75">{cat.count}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {isLoading ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-28 rounded-3xl" />
              ))}
            </div>
          ) : providerList.length === 0 ? (
            <EmptyState
              icon={KeyRound}
              title="No matching providers"
              description="Try clearing the search filter or add a key with Smart Add Key."
              action={
                <Button size="sm" onClick={() => setSmartOpen(true)}>
                  Smart Add Key
                </Button>
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {providerList.map((p) => {
                const isActive = isProviderConfigured(p)
                const isEnabled = !disabledSet.has(p.provider_id)
                const keyCount = p.key_count ?? p.api_key_count ?? 0
                return (
                  <Card
                    key={p.provider_id}
                    size="sm"
                    className={cn(
                      'cursor-pointer transition-[border-color,opacity,background-color] duration-200 hover:border-foreground/25',
                      isActive && isEnabled && 'border-emerald-500/35',
                      isActive && !isEnabled && 'border-amber-500/30 opacity-70',
                    )}
                    onClick={() => {
                      setEditingProviderId(p.provider_id)
                      setFieldDraft({})
                      setEditTab('easy')
                    }}
                  >
                    <CardHeader>
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <ProviderLogo
                            providerId={p.provider_id}
                            name={p.display_name || p.name}
                            logoFilename={p.logo_filename}
                          />
                          <div className="min-w-0">
                            <CardTitle className="truncate text-sm">{p.display_name || p.name || p.provider_id}</CardTitle>
                            <p className="font-mono text-[11px] text-muted-foreground">{p.provider_id}</p>
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <Badge
                            variant={isActive ? (isEnabled ? 'default' : 'outline') : 'outline'}
                            className={cn(
                              isActive && isEnabled && 'bg-emerald-600 text-white hover:bg-emerald-600',
                              isActive && !isEnabled && 'border-amber-500/40 text-amber-400',
                            )}
                          >
                            {isActive
                              ? !isEnabled
                                ? 'Paused'
                                : keyCount > 1
                                  ? `${keyCount} keys`
                                  : 'Active'
                              : p.kind === 'local' || p.is_local || p.local
                                ? 'Local'
                                : 'Add'}
                          </Badge>
                          {isActive && (
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              title={isEnabled ? 'Disable provider' : 'Enable provider'}
                              className="flex items-center"
                            >
                              <Switch
                                checked={isEnabled}
                                onCheckedChange={(checked) =>
                                  toggleProvider.mutate({ providerId: p.provider_id, enabled: checked })
                                }
                              />
                            </div>
                          )}
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between gap-2 pt-0 text-xs text-muted-foreground">
                      <div className="flex min-w-0 items-center gap-2">
                        {(() => {
                          const meta = presetById.get(p.provider_id)
                          const kind = meta?.kind ?? (p.local || p.is_local ? 'local' : 'vendor')
                          return (
                            <span className="rounded-md border border-border/70 bg-muted/30 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              {KIND_LABELS[kind]}
                            </span>
                          )
                        })()}
                        <span className="truncate">
                          {isActive
                            ? isEnabled
                              ? 'Configured'
                              : 'Paused'
                            : presetById.get(p.provider_id)?.credential_url
                              ? ''
                              : 'Ready'}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {!isActive && (presetById.get(p.provider_id)?.credential_url || presetById.get(p.provider_id)?.website_url) && (
                          <a
                            href={presetById.get(p.provider_id)?.credential_url || presetById.get(p.provider_id)?.website_url}
                            target="_blank"
                            rel="noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
                          >
                            Key <ExternalLink className="size-3" />
                          </a>
                        )}
                        {isActive && (
                          <Button
                            size="xs"
                            variant="ghost"
                            onClick={(e) => {
                              e.stopPropagation()
                              testProvider.mutate(p.provider_id)
                            }}
                            disabled={testingProviderId === p.provider_id}
                          >
                            <Zap className={cn('size-3', testingProviderId === p.provider_id && 'animate-pulse text-primary')} />
                            {testingProviderId === p.provider_id ? 'Testing…' : 'Test'}
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                )
              })}
            </div>
          )}

          {/* Custom Providers section */}
          {(cfg?.custom_providers ?? []).length > 0 && (
            <section className="space-y-3 pt-2">
              <h2 className="text-sm font-medium">Custom OpenAI-Compatible Endpoints</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {cfg?.custom_providers.map((cp) => {
                  const isEnabled = !disabledSet.has(cp.provider_id)
                  return (
                    <Card
                      key={cp.provider_id}
                      size="sm"
                      className={cn(
                        'cursor-pointer transition-[border-color,opacity] duration-200 hover:border-foreground/25',
                        isEnabled ? 'border-sky-500/35' : 'border-amber-500/30 opacity-70',
                      )}
                      onClick={() => {
                        setEditingProviderId(cp.provider_id)
                        setFieldDraft({})
                        setEditTab('advanced')
                      }}
                    >
                      <CardHeader>
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <CardTitle className="truncate text-sm">{cp.display_name || cp.provider_id}</CardTitle>
                            <p className="truncate font-mono text-[11px] text-muted-foreground">{cp.base_url}</p>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Badge variant="outline" className={cn(!isEnabled && 'border-amber-500/40 text-amber-400')}>
                              {isEnabled ? 'Active' : 'Paused'}
                            </Badge>
                            <div
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => e.stopPropagation()}
                              title={isEnabled ? 'Disable provider' : 'Enable provider'}
                              className="flex items-center"
                            >
                              <Switch
                                checked={isEnabled}
                                onCheckedChange={(checked) =>
                                  toggleProvider.mutate({ providerId: cp.provider_id, enabled: checked })
                                }
                              />
                            </div>
                          </div>
                        </div>
                      </CardHeader>
                      <CardContent className="flex items-center justify-between gap-2 pt-0">
                        <span className="truncate font-mono text-[11px] text-muted-foreground">
                          {cp.default_model || (cp.model_ids?.[0] ?? cp.provider_id.slice(0, 14))}
                        </span>
                        <Button
                          size="xs"
                          variant="ghost"
                          disabled={testingProviderId === cp.provider_id}
                          onClick={(e) => {
                            e.stopPropagation()
                            testProvider.mutate(cp.provider_id)
                          }}
                        >
                          <Zap className={cn('size-3', testingProviderId === cp.provider_id && 'animate-pulse text-primary')} />
                          {testingProviderId === cp.provider_id ? 'Testing…' : 'Test'}
                        </Button>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            </section>
          )}
        </div>
      )}

      {tab === 'quota' && (
        <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
          {pageHeader}

          <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
            <div>
              <h2 className="text-sm font-semibold text-foreground">Pooled Quota Signals</h2>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Live telemetry across {quota?.summary.configured_keys_total ?? 0} configured API keys.
              </p>
            </div>
            <div className="flex items-center gap-2">
              {(quota?.alerts ?? []).length > 0 && (
                <Button variant="outline" size="sm" onClick={() => resetHealth.mutate()} disabled={resetHealth.isPending}>
                  Clear Cooldowns
                </Button>
              )}
              <Button variant="outline" size="sm" onClick={() => syncQuota.mutate()} disabled={syncQuota.isPending}>
                <RefreshCw className={cn('size-3.5', syncQuota.isPending && 'animate-spin')} />
                Sync Quotas
              </Button>
            </div>
          </div>

          {(() => {
            const seen = new Set<string>()
            const uniqueAlerts = (quota?.alerts ?? []).filter((a) => {
              const key = a.message.replace(/\([^)]*s\)/g, '').trim().toLowerCase()
              if (seen.has(key)) return false
              seen.add(key)
              return true
            })
            if (uniqueAlerts.length === 0) return null
            return (
              <div className="divide-y divide-border/60 bg-background/20">
                <div className="flex items-center justify-between px-6 py-2.5">
                  <span className="text-xs font-semibold text-foreground">
                    Live Key Health Notices ({uniqueAlerts.length})
                  </span>
                  <span className="text-[11px] text-muted-foreground">Deduplicated live state</span>
                </div>
                {uniqueAlerts.map((a, i) => {
                  const isAuth = a.message.toLowerCase().includes('auth') || a.message.toLowerCase().includes('quarantin')
                  return (
                    <div key={i} className="flex items-center gap-3 px-6 py-3 text-xs">
                      <span
                        className={cn(
                          'size-2 shrink-0 rounded-full',
                          isAuth ? 'bg-destructive' : 'bg-amber-400',
                        )}
                      />
                      <span className="min-w-0 flex-1 text-foreground/90">{a.message}</span>
                      <Badge variant="outline" className="shrink-0 font-mono text-[10px]">
                        {isAuth ? 'auth' : 'cooldown'}
                      </Badge>
                    </div>
                  )
                })}
              </div>
            )
          })()}

          <div>
            <Table>
              <TableHeader>
                <TableRow className="border-b border-border/80 hover:bg-transparent">
                  <TableHead className="px-6 py-3.5 text-xs font-semibold text-muted-foreground">Provider</TableHead>
                  <TableHead className="px-4 py-3.5 text-right text-xs font-semibold text-muted-foreground">Keys</TableHead>
                  <TableHead className="px-4 py-3.5 text-right text-xs font-semibold text-muted-foreground">Requests</TableHead>
                  <TableHead className="px-4 py-3.5 text-right text-xs font-semibold text-muted-foreground">Tokens</TableHead>
                  <TableHead className="px-4 py-3.5 text-right text-xs font-semibold text-muted-foreground">Headroom</TableHead>
                  <TableHead className="px-6 py-3.5 text-right text-xs font-semibold text-muted-foreground">Source</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(quota?.providers ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="px-6 py-10 text-center text-xs text-muted-foreground">
                      No quota signals recorded yet. Send requests or click Sync Quotas.
                    </TableCell>
                  </TableRow>
                ) : (
                  (quota?.providers ?? []).map((p) => {
                    const label = p.provider_id.startsWith('custom_')
                      ? p.display_name || `Custom (${p.provider_id.slice(7, 13)})`
                      : p.display_name || p.provider_id
                    return (
                      <TableRow key={p.provider_id} className="border-b border-border/60 last:border-b-0">
                        <TableCell className="px-6 py-3.5">
                          <div className="flex items-center gap-3">
                            <ProviderLogo providerId={p.provider_id} name={label} className="size-7 rounded-lg" />
                            <span className="text-[13px] font-medium text-foreground">{label}</span>
                          </div>
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          {p.key_count ?? 0}
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          {p.requests ?? 0}
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          {formatCompactNumber((p.input_tokens ?? 0) + (p.output_tokens ?? 0))}
                        </TableCell>
                        <TableCell className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                          {p.headroom_pct != null ? `${p.headroom_pct.toFixed(0)}%` : '—'}
                        </TableCell>
                        <TableCell className="px-6 py-3.5 text-right">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {(p.quota_source || 'estimated').replace(/_/g, ' ')}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </div>
      )}

      {tab === 'endpoint' && (
        <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
          {pageHeader}
          <div className="grid divide-y divide-border/70 md:grid-cols-2 md:divide-x md:divide-y-0">
            <section className="space-y-4 px-6 py-5">
              <div>
                <h2 className="text-sm font-semibold">OpenAI-Compatible Endpoint</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Drop-in Base URL for Cursor, Continue, OpenCode, Aider, and OpenAI SDKs.
                </p>
              </div>
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Base URL</span>
                  <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/35 px-3.5 py-2.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{endpointBase}/v1</code>
                    <CopyButton text={`${endpointBase}/v1`} />
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Gateway API Key</span>
                  <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/35 px-3.5 py-2.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">unicc</code>
                    <CopyButton text="unicc" />
                  </div>
                </div>
              </div>
            </section>

            <section className="space-y-4 px-6 py-5">
              <div>
                <h2 className="text-sm font-semibold">Anthropic Messages Endpoint</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Point Claude Desktop or Claude Code directly at Uni-Claude.
                </p>
              </div>
              <div className="space-y-2.5">
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Gateway Base URL</span>
                  <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/35 px-3.5 py-2.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">{endpointBase}</code>
                    <CopyButton text={endpointBase} />
                  </div>
                </div>
                <div className="space-y-1">
                  <span className="text-[11px] font-medium text-muted-foreground">Terminal Env Command</span>
                  <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/35 px-3.5 py-2.5">
                    <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
                      ANTHROPIC_BASE_URL={endpointBase} ANTHROPIC_AUTH_TOKEN=unicc
                    </code>
                    <CopyButton text={`ANTHROPIC_BASE_URL=${endpointBase} ANTHROPIC_AUTH_TOKEN=unicc`} />
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* One-Paste Smart Key Dialog */}
      <Dialog
        open={smartOpen}
        onOpenChange={(open) => {
          setSmartOpen(open)
          if (!open) resetSmartModal()
        }}
      >
        <DialogPopup className="max-w-2xl rounded-2xl border border-border bg-card p-7 shadow-2xl">
          <div className="space-y-1.5">
            <DialogTitle className="flex items-center gap-2.5 text-lg font-semibold tracking-tight">
              <Sparkles className="size-4.5 text-primary" /> Smart Add API Key
            </DialogTitle>
            <p className="text-[13px] text-muted-foreground">
              Paste your key once to auto-detect the provider, tune failover headroom, and wire it into smart routing.
            </p>
          </div>

          <div className="mt-6 max-h-[68vh] space-y-5 overflow-y-auto pr-1">
            {/* Clean Key Input */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-foreground">API Key</label>
              <KeyInput
                value={pastedKey}
                onChange={(v) => {
                  setPastedKey(v)
                  const trimmed = v.trim()
                  if (trimmed.length >= 8) detectKey.mutate(trimmed)
                  else {
                    setDetected(null)
                    setSelectedProvider('')
                  }
                }}
                placeholder="Enter or paste your API key"
                label="API Key"
              />
            </div>

            {/* Live Detection Result */}
            {detectKey.isPending && (
              <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/30 px-4 py-3 text-xs text-muted-foreground">
                <RefreshCw className="size-3.5 animate-spin text-primary" />
                Detecting provider…
              </div>
            )}

            {!detectKey.isPending && detected?.candidates && detected.candidates.length > 0 && (
              <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/[0.08] p-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 font-semibold text-emerald-400">
                    <CheckCircle2 className="size-4" />
                    <span>
                      {detected.candidates.length > 1 ? 'Multiple matching providers' : 'Provider detected'}
                    </span>
                  </div>
                  {detected.masked_preview && (
                    <code className="rounded-md bg-black/25 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                      {detected.masked_preview}
                    </code>
                  )}
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {detected.candidates.map((c) => {
                    const active = selectedProvider === c.provider_id
                    const pct = typeof c.confidence === 'number' ? `${Math.round(c.confidence * 100)}%` : ''
                    return (
                      <button
                        key={c.provider_id}
                        type="button"
                        onClick={() => setSelectedProvider(c.provider_id)}
                        className={cn(
                          'inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium transition-colors',
                          active
                            ? 'border-primary bg-primary text-primary-foreground'
                            : 'border-border/70 bg-background/50 text-foreground hover:bg-muted',
                        )}
                      >
                        <ProviderLogo providerId={c.provider_id} name={c.display_name} className="size-4 rounded" />
                        <span>{c.display_name}</span>
                        {pct && <span className="font-mono text-[10px] opacity-80">{pct}</span>}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {!detectKey.isPending && detected && (!detected.candidates || detected.candidates.length === 0) && pastedKey.trim().length >= 8 && (
              <div className="rounded-xl border border-amber-500/35 bg-amber-500/[0.08] px-4 py-3 text-xs text-amber-300">
                Could not auto-detect this key format. Pick the provider manually below.
              </div>
            )}

            {smartError && (
              <div className="rounded-xl border border-destructive/40 bg-destructive/12 px-4 py-3 text-xs text-destructive">
                {smartError}
              </div>
            )}

            {/* Routing & Tier Controls */}
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Provider</label>
                <GlassSelect
                  value={selectedProvider}
                  onChange={setSelectedProvider}
                  searchable
                  placeholder="Auto-detect"
                  options={[
                    { value: '', label: 'Auto-detect' },
                    ...normalizedProviders.map((info) => ({
                      value: info.provider_id,
                      label: info.display_name || info.name || info.provider_id,
                      hint: info.provider_id,
                    })),
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Routing Strategy</label>
                <GlassSelect
                  value={strategy}
                  onChange={setStrategy}
                  options={[
                    { value: 'balanced', label: 'Balanced' },
                    { value: 'smartest', label: 'Smartest' },
                    { value: 'fastest', label: 'Fastest' },
                    { value: 'reliable', label: 'Reliable' },
                  ]}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">Assign Tier</label>
                <GlassSelect
                  value={assignTier}
                  onChange={setAssignTier}
                  options={[
                    { value: '', label: 'Automatic' },
                    { value: 'opus', label: 'Opus (Heavy)' },
                    { value: 'sonnet', label: 'Sonnet (Balanced)' },
                    { value: 'haiku', label: 'Haiku (Fast)' },
                  ]}
                />
              </div>
            </div>

            {/* Preemptive Headroom Slider */}
            <div className="space-y-2 rounded-xl border border-border/70 bg-background/25 px-4 py-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-foreground">Preemptive Failover Headroom</span>
                <span className="font-mono text-muted-foreground tabular-nums">{preemptiveHeadroom}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                step={5}
                value={preemptiveHeadroom}
                onChange={(e) => setPreemptiveHeadroom(Number(e.target.value))}
                className="uc-slider w-full"
              />
              <p className="text-[11px] text-muted-foreground">
                Switch to the next healthy key before quota drops below this remaining headroom.
              </p>
            </div>

            {/* Clean Toggle Grid */}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/25 px-4 py-3 text-xs">
                <div>
                  <div className="font-medium text-foreground">Smart Routing</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">Auto-pick healthiest key</div>
                </div>
                <Switch checked={enableSmartRouting} onCheckedChange={setEnableSmartRouting} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/25 px-4 py-3 text-xs">
                <div>
                  <div className="font-medium text-foreground">Cross-Provider Failover</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">Jump providers on 429/402</div>
                </div>
                <Switch checked={crossProviderFailover} onCheckedChange={setCrossProviderFailover} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/25 px-4 py-3 text-xs">
                <div>
                  <div className="font-medium text-foreground">Add to Fallback Chain</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">Include in backup order</div>
                </div>
                <Switch checked={addFallback} onCheckedChange={setAddFallback} />
              </label>
              <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/25 px-4 py-3 text-xs">
                <div>
                  <div className="font-medium text-foreground">Set Recommended Default</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">Make top model active now</div>
                </div>
                <Switch checked={setDefault} onCheckedChange={setSetDefault} />
              </label>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-2.5 border-t border-border/70 pt-4">
            <Button variant="ghost" size="sm" onClick={() => setSmartOpen(false)} className="h-9 px-4">
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={!pastedKey.trim() || setupSmartKey.isPending}
              onClick={() => setupSmartKey.mutate()}
              className="h-9 px-5 font-medium"
            >
              {setupSmartKey.isPending ? (
                <>
                  <RefreshCw className="size-3.5 animate-spin" /> Configuring…
                </>
              ) : (
                'Auto-Configure Key'
              )}
            </Button>
          </div>
        </DialogPopup>
      </Dialog>

      {/* Provider Editor Dialog (Easy & Advanced tabs) */}
      <Dialog
        open={editingProviderId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setEditingProviderId(null)
            setFieldDraft({})
          }
        }}
      >
        <DialogPopup className="max-w-2xl rounded-2xl border border-border bg-card p-6 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {editingProviderId && (
                <ProviderLogo
                  providerId={editingProviderId}
                  name={editingInfo?.display_name || editingInfo?.name || editingCustom?.display_name}
                  logoFilename={editingInfo?.logo_filename}
                  className="size-9 rounded-xl"
                />
              )}
              <div className="min-w-0">
                <DialogTitle className="truncate text-base font-semibold">
                  {editingCustom?.display_name || editingInfo?.display_name || editingInfo?.name || editingProviderId}
                </DialogTitle>
                <p className="truncate font-mono text-xs text-muted-foreground">{editingProviderId}</p>
              </div>
            </div>
            <SegmentedControl
              value={editTab}
              onValueChange={setEditTab}
              options={[
                { value: 'easy', label: 'Easy' },
                { value: 'advanced', label: 'Advanced' },
              ]}
              ariaLabel="Provider settings tab"
            />
          </div>

          <div className="mt-5 max-h-[58vh] space-y-3.5 overflow-y-auto pr-1">
            {/* Live Provider Enable/Disable Toggle (works for built-in & custom providers) */}
            {editingProviderId && (
              <div className="flex items-center justify-between gap-4 rounded-xl border border-border/80 bg-background/35 px-4 py-3.5">
                <div>
                  <div className="text-[13px] font-semibold text-foreground">
                    Provider Active in Routing
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {!disabledSet.has(editingProviderId)
                      ? 'Enabled — included in model selection and automatic failover.'
                      : 'Paused — skipped by smart routing until re-enabled.'}
                  </p>
                </div>
                <Switch
                  checked={!disabledSet.has(editingProviderId)}
                  onCheckedChange={(checked) =>
                    toggleProvider.mutate({ providerId: editingProviderId, enabled: checked })
                  }
                />
              </div>
            )}

            {/* Custom Provider Metadata & Controls */}
            {editingCustom && (
              <div className="space-y-3 rounded-xl border border-border/80 bg-background/35 p-4 text-xs">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground">Base URL</div>
                    <code className="mt-1 block truncate font-mono text-foreground">{editingCustom.base_url}</code>
                  </div>
                  <div>
                    <div className="text-[11px] font-medium text-muted-foreground">API Format</div>
                    <code className="mt-1 block font-mono text-foreground">{editingCustom.api_format || 'openai_chat'}</code>
                  </div>
                </div>
                {Array.isArray(editingCustom.model_ids) && editingCustom.model_ids.length > 0 && (
                  <div>
                    <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">
                      Configured Models ({editingCustom.model_ids.length})
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {editingCustom.model_ids.map((m) => (
                        <Badge key={m} variant="secondary" className="font-mono text-[11px]">
                          {m}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {editTab === 'advanced' && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-background/35 px-4 py-3.5 text-xs">
                <div>
                  <div className="font-semibold text-foreground">Health & Quota Controls</div>
                  <p className="mt-0.5 text-muted-foreground">Clear rate-limit cooldowns or refresh quota telemetry.</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={resetHealth.isPending}
                    onClick={() => resetHealth.mutate()}
                  >
                    Clear Cooldowns
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={syncQuota.isPending}
                    onClick={() => syncQuota.mutate()}
                  >
                    <RefreshCw className={cn('size-3.5', syncQuota.isPending && 'animate-spin')} />
                    Sync Quotas
                  </Button>
                </div>
              </div>
            )}

            {easyFields.length === 0 && !editingCustom && editTab !== 'advanced' ? (
              <p className="py-6 text-center text-xs text-muted-foreground">
                No additional settings for this tab.
              </p>
            ) : (
              easyFields.map((f) => {
                const isSecret = Boolean(f.secret || f.sensitive || f.type === 'api_key_list')
                const isConfigured = Boolean(f.configured || f.is_set)
                const savedCount =
                  f.type === 'api_key_list' && f.value && typeof f.value === 'object'
                    ? (f.value as ApiKeyListValue).entries.length
                    : 0
                const scalarVal =
                  typeof f.value === 'string' || typeof f.value === 'number' || typeof f.value === 'boolean'
                    ? String(f.value)
                    : ''
                const val = fieldDraft[f.key] ?? (isSecret ? '' : scalarVal)
                const showDesc = Boolean(f.description && f.description.trim() !== f.label.trim())
                return (
                  <div key={f.key} className="space-y-2.5 rounded-2xl border border-border bg-background/40 p-4">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[13px] font-semibold text-foreground">{f.label}</label>
                      {isSecret && isConfigured && (
                        <Badge variant="outline" className="border-emerald-500/40 font-mono text-[11px] text-emerald-400">
                          {savedCount > 0 ? `${savedCount} saved` : f.masked || 'configured'}
                        </Badge>
                      )}
                    </div>
                    {showDesc && (
                      <p className="text-xs leading-relaxed text-muted-foreground">{f.description}</p>
                    )}
                    {isSecret && isConfigured && !val && (
                      <KeyReveal
                        value={f.masked && !f.masked.includes('*') ? f.masked : `key_${editingProviderId || 'saved'}`}
                        label={f.label}
                        mode="hold"
                        copyable={false}
                        prefix={3}
                        suffix={0}
                      />
                    )}
                    {isSecret ? (
                      <KeyInput
                        value={val}
                        onChange={(v) => setFieldDraft((prev) => ({ ...prev, [f.key]: v }))}
                        placeholder={
                          isConfigured
                            ? 'Paste new key(s) to replace (comma-separated)'
                            : f.placeholder || 'Paste API key(s)…'
                        }
                        label={f.label}
                      />
                    ) : (
                      <Input
                        value={val}
                        onChange={(e) => setFieldDraft((prev) => ({ ...prev, [f.key]: e.target.value }))}
                        placeholder={f.placeholder || f.default || ''}
                        className="font-mono text-xs"
                      />
                    )}
                  </div>
                )
              })
            )}
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <div className="flex items-center gap-2">
              {editingProviderId && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => testProvider.mutate(editingProviderId)}
                  disabled={testProvider.isPending}
                >
                  <Zap className="size-3.5" /> Test
                </Button>
              )}
              {editingFields.some((f) => (f.secret || f.type === 'api_key_list') && (f.configured || f.is_set)) && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:text-destructive"
                  onClick={() => {
                    const secretField = editingFields.find((f) => f.secret || f.sensitive || f.type === 'api_key_list')
                    if (!secretField) return
                    if (secretField.type === 'api_key_list') {
                      const listVal = secretField.value as ApiKeyListValue | null
                      const revision = listVal && typeof listVal === 'object' ? listVal.revision : null
                      saveProvider.mutate({ [secretField.key]: { revision, entries: [] } })
                    } else {
                      saveProvider.mutate({ [secretField.key]: '' })
                    }
                  }}
                >
                  <Trash2 className="size-3.5" /> Clear Key
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setEditingProviderId(null)}>
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={Object.keys(fieldDraft).length === 0 || saveProvider.isPending}
                onClick={() => {
                  const payload = buildSavePayload()
                  if (payload) saveProvider.mutate(payload)
                }}
              >
                {saveProvider.isPending ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </div>
        </DialogPopup>
      </Dialog>
    </div>
  )
}

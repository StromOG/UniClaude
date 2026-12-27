import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  DndContext,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core'
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  Check,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  GripVertical,
  Layers,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  X,
  Zap,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  apiFetch,
  displayModelName,
  formatCompactNumber,
  providerSlugFromModel,
  type AdminModelsResponse,
  type AdminStatusResponse,
  type BanditWeightsResponse,
  type CacheStatsResponse,
  type EcosystemSnapshot,
  type ForecastResponse,
  type FreeTierResponse,
  type FusionResponse,
  type RoutingHealthResponse,
} from '@/lib/api'
import { usePrefs } from '@/lib/prefs'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'
import { FloatingBar, MarkdownBlock, PageHeader, ProviderLogo, providerColor } from '@/components/shared'
import { MagpieGroupsTab } from '@/components/MagpieGroupsTab'
import { GlassSelect } from '@/components/ui/glass-select'
import { cn } from '@/lib/utils'

type ModelsTab = 'chat' | 'groups' | 'fusion' | 'free-hub'

function SortableModelRow({
  model,
  index,
  isActive,
  label,
  compact,
  onActivate,
  disabled,
}: {
  model: string
  index: number
  isActive: boolean
  label?: string
  compact: boolean
  onActivate: (m: string) => void
  disabled: boolean
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: model })
  const provider = providerSlugFromModel(model)
  const shortName = label || displayModelName(model)

  return (
    <TableRow
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(isDragging && 'relative z-20 bg-card shadow-lg', isActive && 'bg-accent/40')}
    >
      <TableCell className={cn('w-9', compact ? 'py-1.5' : 'py-2.5')}>
        <button
          type="button"
          {...attributes}
          {...listeners}
          className="cursor-grab text-muted-foreground hover:text-foreground active:cursor-grabbing"
          aria-label={`Reorder ${model}`}
        >
          <GripVertical className="size-4" />
        </button>
      </TableCell>
      <TableCell className={cn('w-10 font-mono text-xs text-muted-foreground tabular-nums', compact ? 'py-1.5' : 'py-2.5')}>
        {index + 1}
      </TableCell>
      <TableCell className={cn(compact ? 'py-1.5' : 'py-2.5')}>
        <div className="flex items-center gap-2.5">
          <ProviderLogo providerId={provider} className="size-6" />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate font-medium">{shortName}</span>
              {isActive && (
                <Badge variant="outline" className="border-emerald-500/40 text-[10px] text-emerald-600 dark:text-emerald-400">
                  Active
                </Badge>
              )}
            </div>
            <div className="truncate font-mono text-[11px] text-muted-foreground">{model}</div>
          </div>
        </div>
      </TableCell>
      <TableCell className={cn('hidden sm:table-cell', compact ? 'py-2' : 'py-3')}>
        <Badge
          variant="secondary"
          className="font-mono text-[11px]"
          title={provider || 'default'}
        >
          {provider?.startsWith('custom_')
            ? `custom · ${provider.slice(7, 13)}`
            : provider || 'default'}
        </Badge>
      </TableCell>
      <TableCell className={cn('text-right', compact ? 'py-2' : 'py-3')}>
        <Button
          size="sm"
          variant={isActive ? 'secondary' : 'outline'}
          disabled={isActive || disabled}
          onClick={() => onActivate(model)}
        >
          {isActive ? (
            <>
              <Check className="size-3.5" /> In Use
            </>
          ) : (
            'Use Model'
          )}
        </Button>
      </TableCell>
    </TableRow>
  )
}

export default function ModelsPage({ initialTab = 'chat' }: { initialTab?: ModelsTab }) {
  const qc = useQueryClient()
  const { prefs } = usePrefs()
  const [tab, setTab] = useState<ModelsTab>(initialTab)
  const [search, setSearch] = useState('')
  const [providerFilter, setProviderFilter] = useState('all')
  const [stagedOrder, setStagedOrder] = useState<string[] | null>(null)
  const [showMoreOptions, setShowMoreOptions] = useState(false)
  const [showAllBudget, setShowAllBudget] = useState(false)
  const [aliasName, setAliasName] = useState('')
  const [aliasTarget, setAliasTarget] = useState('')

  // Fusion state
  const [fusionPrompt, setFusionPrompt] = useState('')
  const [fusionK, setFusionK] = useState(3)
  const [fusionMode, setFusionMode] = useState<'auto' | 'custom'>('auto')
  const [fusionModels, setFusionModels] = useState<string[]>([])
  const [fusionJudge, setFusionJudge] = useState('auto')
  const [fusionResult, setFusionResult] = useState<FusionResponse | null>(null)

  const refetchMs = prefs.autoRefreshSec > 0 ? prefs.autoRefreshSec * 1000 : false

  const { data: status } = useQuery<AdminStatusResponse>({
    queryKey: ['status'],
    queryFn: () => apiFetch('/admin/api/status'),
    refetchInterval: refetchMs,
  })
  const { data: modelsData, isLoading: modelsLoading } = useQuery<AdminModelsResponse>({
    queryKey: ['models'],
    queryFn: () => apiFetch('/admin/api/models'),
  })
  const { data: freeTier } = useQuery<FreeTierResponse>({
    queryKey: ['free-tier'],
    queryFn: () => apiFetch('/admin/api/free-tier'),
    refetchInterval: 30_000,
  })
  const { data: weights } = useQuery<BanditWeightsResponse>({
    queryKey: ['bandit-weights'],
    queryFn: () => apiFetch('/admin/api/routing/weights'),
    refetchInterval: refetchMs,
  })
  const { data: routingHealth } = useQuery<RoutingHealthResponse>({
    queryKey: ['routing-health'],
    queryFn: () => apiFetch('/admin/api/routing/health'),
    refetchInterval: refetchMs,
  })
  const { data: penalties } = useQuery<{
    candidates: Array<{ provider_id: string; score?: number; penalty?: number; reason?: string; status?: string }>
  }>({
    queryKey: ['routing-penalties'],
    queryFn: () => apiFetch('/admin/api/routing/penalties'),
    refetchInterval: refetchMs,
  })
  const { data: cacheStats } = useQuery<CacheStatsResponse>({
    queryKey: ['cache-stats'],
    queryFn: () => apiFetch('/admin/api/cache/stats'),
    refetchInterval: refetchMs,
  })
  const { data: forecast } = useQuery<ForecastResponse>({
    queryKey: ['quota-forecast'],
    queryFn: () => apiFetch('/admin/api/quota/forecast'),
    refetchInterval: 30_000,
  })
  const { data: ecosystem } = useQuery<EcosystemSnapshot>({
    queryKey: ['ecosystem'],
    queryFn: () => apiFetch('/admin/api/ecosystem'),
  })
  const { data: disabledData } = useQuery<{ disabled_providers: string[] }>({
    queryKey: ['disabled-providers'],
    queryFn: () => apiFetch('/admin/api/providers/disabled'),
  })
  const disabledSet = useMemo(
    () => new Set(disabledData?.disabled_providers ?? []),
    [disabledData?.disabled_providers],
  )

  const refreshModels = useMutation({
    mutationFn: () => apiFetch('/admin/api/models/refresh', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['models'] })
      toast.success('Refreshed provider model catalogs')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const activateModel = useMutation({
    mutationFn: (model: string) =>
      apiFetch('/admin/api/config/apply', { method: 'POST', body: JSON.stringify({ values: { MODEL: model } }) }),
    onSuccess: (_res, model) => {
      void qc.invalidateQueries({ queryKey: ['status'] })
      void qc.invalidateQueries({ queryKey: ['config'] })
      void qc.invalidateQueries({ queryKey: ['ecosystem'] })
      toast.success(`Active model switched to ${displayModelName(model)}`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const updateWeights = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      apiFetch('/admin/api/routing/weights', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['bandit-weights'] })
      void qc.invalidateQueries({ queryKey: ['routing-penalties'] })
      toast.success('Routing profile updated')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const resetHealth = useMutation({
    mutationFn: () => apiFetch('/admin/api/routing/reset-health', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['routing-health'] })
      void qc.invalidateQueries({ queryKey: ['routing-penalties'] })
      toast.success('Cleared cooldowns and routing penalties')
    },
  })

  const saveOrder = useMutation({
    mutationFn: (list: string[]) =>
      apiFetch('/admin/api/config/apply', {
        method: 'POST',
        body: JSON.stringify({
          values: {
            MODEL: list[0],
            MODEL_FALLBACKS: list.slice(1, 16).join(','),
          },
        }),
      }),
    onSuccess: () => {
      setStagedOrder(null)
      void qc.invalidateQueries({ queryKey: ['status'] })
      void qc.invalidateQueries({ queryKey: ['routing-health'] })
      toast.success('Fallback order saved')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const configureCache = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      apiFetch('/admin/api/cache/configure', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cache-stats'] })
      toast.success('Cache settings updated')
    },
  })

  const clearCache = useMutation({
    mutationFn: () => apiFetch('/admin/api/cache/clear', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cache-stats'] })
      toast.success('Response cache cleared')
    },
  })

  const saveAlias = useMutation({
    mutationFn: ({ name, target }: { name: string; target: string }) =>
      apiFetch('/admin/api/commands/execute', {
        method: 'POST',
        body: JSON.stringify({ command: `/uni-alias add ${name} ${target}`, interface: 'panel' }),
      }),
    onSuccess: () => {
      setAliasName('')
      setAliasTarget('')
      void qc.invalidateQueries({ queryKey: ['ecosystem'] })
      toast.success('Alias saved')
    },
  })

  const runFusion = useMutation({
    mutationFn: () =>
      apiFetch<FusionResponse>('/admin/api/fusion', {
        method: 'POST',
        body: JSON.stringify({
          prompt: fusionPrompt,
          max_models: fusionMode === 'custom' && fusionModels.length >= 2 ? fusionModels.length : fusionK,
          models: fusionMode === 'custom' ? fusionModels : [],
          judge_model: fusionJudge !== 'auto' ? fusionJudge : null,
        }),
      }),
    onSuccess: (res) => {
      setFusionResult(res)
      if (!res.ok && res.error) toast.error(res.error)
      else toast.success('Fusion synthesis complete')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const baseModels = useMemo(() => {
    const all = (modelsData?.models ?? []).filter(
      (m) => !disabledSet.has(providerSlugFromModel(m)),
    )
    const active = status?.model
    const chain = routingHealth?.active_route_chain ?? []
    const ordered: string[] = []
    if (active && all.includes(active)) ordered.push(active)
    for (const c of chain) if (all.includes(c) && !ordered.includes(c)) ordered.push(c)
    for (const m of all) if (!ordered.includes(m)) ordered.push(m)
    return ordered
  }, [modelsData?.models, status?.model, routingHealth?.active_route_chain, disabledSet])

  const workingOrder = stagedOrder ?? baseModels
  const providers = useMemo(() => {
    const set = new Set<string>()
    for (const m of workingOrder) {
      const p = providerSlugFromModel(m)
      if (p) set.add(p)
    }
    return Array.from(set).sort()
  }, [workingOrder])

  const filteredModels = useMemo(() => {
    const q = search.trim().toLowerCase()
    return workingOrder.filter((m) => {
      if (providerFilter !== 'all' && providerSlugFromModel(m) !== providerFilter) return false
      if (!q) return true
      const lbl = modelsData?.model_labels?.[m] || ''
      return m.toLowerCase().includes(q) || lbl.toLowerCase().includes(q)
    })
  }, [workingOrder, search, providerFilter, modelsData?.model_labels])

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 5 } }))
  const handleDragEnd = (e: DragEndEvent) => {
    const { active, over } = e
    if (!over || active.id === over.id) return
    const oldIdx = workingOrder.indexOf(String(active.id))
    const newIdx = workingOrder.indexOf(String(over.id))
    if (oldIdx < 0 || newIdx < 0) return
    setStagedOrder(arrayMove(workingOrder, oldIdx, newIdx))
  }

  const totalCatalogM = freeTier?.total_catalog_monthly_tokens_millions ?? 0
  const activeM = freeTier?.active_monthly_tokens_millions ?? 0
  const configuredFree = (freeTier?.providers ?? []).filter((p) => p.configured)
  const visibleFree = showAllBudget ? configuredFree : configuredFree.slice(0, 6)

  const presets = Object.keys(weights?.presets ?? { balanced: {}, smartest: {}, fastest: {}, reliable: {} })

  const pageHeader = (
    <PageHeader
      embedded
      title="Models & Routing"
      description="Smart bandit routing, fallback order, multi-model Fusion, and stacked free-tier token pool."
      divider={false}
      actions={
        <>
          <SegmentedControl
            value={tab}
            onValueChange={setTab}
            options={[
              { value: 'chat', label: 'Models' },
              { value: 'groups', label: 'Groups' },
              { value: 'fusion', label: 'Fusion' },
              { value: 'free-hub', label: 'Free Hub' },
            ]}
            ariaLabel="Models sections"
          />
          <Button variant="outline" size="sm" onClick={() => refreshModels.mutate()} disabled={refreshModels.isPending}>
            <RefreshCw className={cn('size-3.5', refreshModels.isPending && 'animate-spin')} />
            Refresh
          </Button>
        </>
      }
    />
  )

  return (
    <div className="uc-page-enter space-y-6">
      {tab === 'chat' && (
        <div className="space-y-6">
          {/* Unified Header + Stacked Free-Tier Budget + Bandit Routing Strategy */}
          <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
            {pageHeader}

            {/* Monthly Token Budget stacked bar (freellmapi style) */}
            {freeTier && (
              <section className="px-6 py-5">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-medium">Stacked Free-Tier Token Budget</h2>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    <span className="font-medium text-foreground">{formatCompactNumber(activeM * 1_000_000)}</span> active/mo
                    <span className="mx-1.5">·</span>
                    {freeTier.configured_free_providers} of {freeTier.total_catalog_providers} providers
                    <span className="mx-1.5">·</span>
                    {formatCompactNumber(totalCatalogM * 1_000_000)} catalog capacity
                  </span>
                </div>
                <div className="flex h-2.5 overflow-hidden rounded-full bg-muted">
                  {freeTier.providers.map((p) => {
                    const pct = totalCatalogM > 0 ? (p.monthly_tokens_millions / totalCatalogM) * 100 : 0
                    if (pct <= 0) return null
                    return (
                      <div
                        key={p.provider_id}
                        title={`${p.display_name}: ${p.monthly_tokens_millions}M/mo${p.configured ? ' (configured)' : ''}`}
                        style={{
                          width: `${pct}%`,
                          backgroundColor: providerColor(p.provider_id),
                          opacity: p.configured ? 1 : 0.2,
                        }}
                      />
                    )
                  })}
                </div>
                {configuredFree.length > 0 && (
                  <div className="mt-4 grid grid-cols-1 gap-x-5 gap-y-1.5 text-xs tabular-nums sm:grid-cols-2 lg:grid-cols-3">
                    {visibleFree.map((p) => (
                      <div key={p.provider_id} className="flex min-w-0 items-center gap-2">
                        <span
                          className="size-2 shrink-0 rounded-sm"
                          style={{ backgroundColor: providerColor(p.provider_id) }}
                        />
                        <span className="truncate">{p.display_name}</span>
                        <span className="flex-1" />
                        <span className="font-mono text-muted-foreground">{p.monthly_tokens_millions}M/mo</span>
                      </div>
                    ))}
                  </div>
                )}
                {configuredFree.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setShowAllBudget((v) => !v)}
                    className="mt-2.5 flex w-full items-center justify-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                  >
                    {showAllBudget ? 'Show less' : `Show all ${configuredFree.length} configured free providers`}
                    <ChevronDown className={cn('size-3.5 transition-transform', showAllBudget && 'rotate-180')} />
                  </button>
                )}
              </section>
            )}

            {/* Routing Strategy Section */}
            <section className="px-6 py-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-medium">Bandit Routing Strategy</h2>
                  <p className="text-xs text-muted-foreground">
                    Automatic scoring across reliability, speed, intelligence, and headroom.
                  </p>
                </div>
                <SegmentedControl
                  value={weights?.preset || 'balanced'}
                  onValueChange={(p) => updateWeights.mutate({ preset: p })}
                  options={presets.map((p) => ({
                    value: p,
                    label: p.charAt(0).toUpperCase() + p.slice(1),
                  }))}
                  ariaLabel="Routing strategy preset"
                />
              </div>

              {weights && (
                <div className="mt-4 flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
                  <span className="tabular-nums">
                    Reliability <strong className="text-foreground">{Math.round(weights.effective_weights.reliability * 100)}%</strong>
                  </span>
                  <span className="tabular-nums">
                    Speed <strong className="text-foreground">{Math.round(weights.effective_weights.speed * 100)}%</strong>
                  </span>
                  <span className="tabular-nums">
                    Intelligence <strong className="text-foreground">{Math.round(weights.effective_weights.intelligence * 100)}%</strong>
                  </span>
                  {weights.peak_hours.active_now && (
                    <Badge variant="outline" className="border-amber-500/40 text-amber-600 dark:text-amber-400">
                      <Clock className="size-3" /> Peak shift active
                    </Badge>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowMoreOptions((v) => !v)}
                    className="ms-auto inline-flex items-center gap-1 hover:text-foreground"
                  >
                    More options
                    <ChevronDown className={cn('size-3.5 transition-transform', showMoreOptions && 'rotate-180')} />
                  </button>
                </div>
              )}

              {showMoreOptions && (
                <div className="mt-4 grid gap-3 border-t border-border/70 pt-4 sm:grid-cols-3">
                  <div className="flex items-center justify-between rounded-xl border border-border/70 bg-background/30 p-3 text-xs">
                    <div>
                      <div className="font-medium">Peak-Hours Shift</div>
                      <p className="text-muted-foreground">Favor reliability during busy UTC hours</p>
                    </div>
                    <Switch
                      checked={Boolean(weights?.peak_hours.enabled)}
                      onCheckedChange={(checked) =>
                        updateWeights.mutate({
                          peak_hours: {
                            ...(weights?.peak_hours ?? { start_hour: 18, end_hour: 6 }),
                            enabled: checked,
                          },
                        })
                      }
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-border/70 bg-background/30 p-3 text-xs">
                    <div>
                      <div className="font-medium">Exact Response Cache</div>
                      <p className="text-muted-foreground">
                        {cacheStats?.hits ?? 0} hits · {formatCompactNumber(cacheStats?.tokens_saved ?? 0)} tokens saved
                      </p>
                    </div>
                    <Switch
                      checked={Boolean(cacheStats?.enabled)}
                      onCheckedChange={(checked) => configureCache.mutate({ enabled: checked })}
                    />
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-border/70 bg-background/30 p-3 text-xs">
                    <div>
                      <div className="font-medium">Cooldowns & Penalties</div>
                      <p className="text-muted-foreground">
                        {(penalties?.candidates ?? []).length} tracked candidates
                      </p>
                    </div>
                    <Button variant="outline" size="xs" onClick={() => resetHealth.mutate()}>
                      Reset
                    </Button>
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Unified Search Toolbar + Sortable DnD Models Table */}
          <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
            <div className="flex flex-wrap items-center gap-2 px-5 py-3.5">
              <div className="relative min-w-56 flex-1">
                <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search models or providers…"
                  className="pl-8"
                />
                {search && (
                  <button
                    type="button"
                    onClick={() => setSearch('')}
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
              <GlassSelect
                value={providerFilter}
                onChange={setProviderFilter}
                searchable
                align="right"
                className="w-48"
                options={[
                  { value: 'all', label: `All providers (${providers.length})` },
                  ...providers.map((p) => ({ value: p, label: p })),
                ]}
              />
              <Badge variant="outline" className="font-mono text-xs">
                {filteredModels.length} models
              </Badge>
            </div>

            <div>
              {modelsLoading ? (
                <div className="space-y-2 p-5">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full rounded-xl" />
                  ))}
                </div>
              ) : filteredModels.length === 0 ? (
                <div className="p-8 text-center">
                  <Sparkles className="mx-auto mb-3 size-6 text-muted-foreground/60" />
                  <p className="text-sm font-medium">No models match your filter</p>
                  <p className="mx-auto mt-1 max-w-md text-xs text-muted-foreground">
                    Add an API key in Keys & Providers or clear your search filter.
                  </p>
                  <div className="mt-4">
                    <Link to="/keys">
                      <Button size="sm">Open Keys & Providers</Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
                  <SortableContext items={filteredModels} strategy={verticalListSortingStrategy}>
                    <Table>
                      <TableHeader>
                        <TableRow className="border-b border-border/70 hover:bg-transparent">
                          <TableHead className="w-9" />
                          <TableHead className="w-10">#</TableHead>
                          <TableHead>Model</TableHead>
                          <TableHead className="hidden sm:table-cell">Provider</TableHead>
                          <TableHead className="text-right">Action</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {filteredModels.slice(0, 100).map((m, idx) => (
                          <SortableModelRow
                            key={m}
                            model={m}
                            index={idx}
                            isActive={m === status?.model}
                            label={modelsData?.model_labels?.[m]}
                            compact={prefs.compactTables}
                            onActivate={(model) => activateModel.mutate(model)}
                            disabled={activateModel.isPending}
                          />
                        ))}
                      </TableBody>
                    </Table>
                  </SortableContext>
                </DndContext>
              )}
            </div>
          </div>

          {/* Quick Alias Manager */}
          <section data-glass-surface className="rounded-2xl border border-border px-6 py-5">
            <h2 className="text-sm font-medium">Model Aliases</h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Use short names like <code className="font-mono">coding</code>, <code className="font-mono">fast</code>, or <code className="font-mono">smart</code> in <code className="font-mono">/uni-model</code> and CLI.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {Object.entries(ecosystem?.aliases ?? {}).map(([k, v]) => (
                <Badge key={k} variant="secondary" className="gap-1.5 font-mono text-[11px]">
                  <span className="font-semibold text-foreground">{k}</span>
                  <span className="text-muted-foreground">→ {displayModelName(String(v))}</span>
                </Badge>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Input
                value={aliasName}
                onChange={(e) => setAliasName(e.target.value)}
                placeholder="Alias (e.g. coding)"
                className="w-40"
              />
              <Input
                value={aliasTarget}
                onChange={(e) => setAliasTarget(e.target.value)}
                placeholder="provider/model"
                list="uc-model-datalist"
                className="min-w-60 flex-1 font-mono text-xs"
              />
              <datalist id="uc-model-datalist">
                {baseModels.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
              <Button
                size="sm"
                disabled={!aliasName.trim() || !aliasTarget.trim() || saveAlias.isPending}
                onClick={() => saveAlias.mutate({ name: aliasName.trim(), target: aliasTarget.trim() })}
              >
                Save Alias
              </Button>
            </div>
          </section>

          <FloatingBar show={stagedOrder !== null}>
            <span className="text-xs font-medium">Fallback order changed</span>
            <Button variant="ghost" size="xs" onClick={() => setStagedOrder(null)}>
              Discard
            </Button>
            <Button
              size="xs"
              disabled={saveOrder.isPending}
              onClick={() => stagedOrder && saveOrder.mutate(stagedOrder)}
            >
              {saveOrder.isPending ? 'Saving…' : 'Save Order'}
            </Button>
          </FloatingBar>
        </div>
      )}

      {tab === 'groups' && (
        <div className="space-y-6">
          <div data-glass-surface className="overflow-hidden rounded-2xl border border-border">
            {pageHeader}
          </div>
          <MagpieGroupsTab availableModels={workingOrder} />
        </div>
      )}

      {tab === 'fusion' && (
        <div className="space-y-6">
          <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
            {pageHeader}
            <section className="space-y-4 px-6 py-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="flex items-center gap-2 text-sm font-semibold">
                    <Layers className="size-4" /> Multi-Model Fusion Playground
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Query multiple configured models in parallel and synthesize their strongest answer automatically.
                  </p>
                </div>
                <SegmentedControl
                  value={fusionMode}
                  onValueChange={(v) => setFusionMode(v as 'auto' | 'custom')}
                  options={[
                    { value: 'auto', label: 'Auto Panel' },
                    { value: 'custom', label: 'Custom Models' },
                  ]}
                  ariaLabel="Fusion selection mode"
                />
              </div>

              <Textarea
                value={fusionPrompt}
                onChange={(e) => setFusionPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && fusionPrompt.trim() && !runFusion.isPending) {
                    e.preventDefault()
                    runFusion.mutate()
                  }
                }}
                rows={4}
                placeholder="Ask a hard coding, architecture, or reasoning question to compare & synthesize across models… (Ctrl+Enter to run)"
              />

              {fusionMode === 'custom' && (
                <div className="space-y-2 rounded-xl border border-border/70 bg-muted/20 p-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">
                      Select 2–6 panel models ({fusionModels.length} selected)
                    </span>
                    {fusionModels.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setFusionModels([])}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                  <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                    {baseModels.slice(0, 30).map((m) => {
                      const selected = fusionModels.includes(m)
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() =>
                            setFusionModels((prev) =>
                              prev.includes(m)
                                ? prev.filter((x) => x !== m)
                                : prev.length < 6
                                  ? [...prev, m]
                                  : prev,
                            )
                          }
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors',
                            selected
                              ? 'border-primary/50 bg-primary/15 text-foreground font-medium'
                              : 'border-border/70 bg-background/50 text-muted-foreground hover:text-foreground',
                          )}
                        >
                          <ProviderLogo providerId={providerSlugFromModel(m)} className="size-3.5" />
                          <span>{displayModelName(m)}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  {fusionMode === 'auto' && (
                    <div className="flex items-center gap-2">
                      <span className="text-muted-foreground">Panel size:</span>
                      <SegmentedControl
                        value={String(fusionK)}
                        onValueChange={(v) => setFusionK(Number(v))}
                        options={[
                          { value: '2', label: '2' },
                          { value: '3', label: '3' },
                          { value: '4', label: '4' },
                          { value: '5', label: '5' },
                        ]}
                        ariaLabel="Fusion panel size"
                      />
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Judge:</span>
                    <GlassSelect
                      value={fusionJudge}
                      onChange={setFusionJudge}
                      options={[
                        { value: 'auto', label: 'Auto (fastest healthy)' },
                        ...baseModels.slice(0, 20).map((m) => ({
                          value: m,
                          label: displayModelName(m),
                        })),
                      ]}
                      className="w-48"
                    />
                  </div>
                </div>
                <Button
                  disabled={
                    !fusionPrompt.trim() ||
                    runFusion.isPending ||
                    (fusionMode === 'custom' && fusionModels.length < 2)
                  }
                  onClick={() => runFusion.mutate()}
                >
                  <Zap className="size-3.5" />
                  {runFusion.isPending ? 'Synthesizing…' : 'Run Fusion'}
                </Button>
              </div>
            </section>
          </div>

          {runFusion.isPending && (
            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <div className="flex items-center justify-between">
                    <Skeleton className="h-4 w-40" />
                    <Skeleton className="h-5 w-24 rounded-full" />
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <Skeleton className="h-3.5 w-full" />
                  <Skeleton className="h-3.5 w-5/6" />
                  <Skeleton className="h-3.5 w-2/3" />
                </CardContent>
              </Card>
              <div className="grid gap-4 md:grid-cols-2">
                {Array.from({ length: fusionMode === 'custom' ? Math.max(2, fusionModels.length) : fusionK }).map((_, idx) => (
                  <Card key={idx} size="sm">
                    <CardHeader>
                      <Skeleton className="h-4 w-32" />
                    </CardHeader>
                    <CardContent className="space-y-2">
                      <Skeleton className="h-3 w-full" />
                      <Skeleton className="h-3 w-4/5" />
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {!runFusion.isPending && fusionResult?.synthesized && (
            <Card>
              <CardHeader>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2">
                    <Sparkles className="size-4 text-primary" />
                    Synthesized Answer
                  </CardTitle>
                  <div className="flex flex-wrap items-center gap-2">
                    {(fusionResult.judge || fusionResult.judge_model) && (
                      <Badge variant="secondary" className="gap-1.5">
                        <ProviderLogo
                          providerId={providerSlugFromModel(fusionResult.judge || fusionResult.judge_model || '')}
                          className="size-3.5"
                        />
                        <span>Judge: {displayModelName(fusionResult.judge || fusionResult.judge_model || '')}</span>
                      </Badge>
                    )}
                    {fusionResult.panel_count != null && (
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {fusionResult.succeeded_count ?? 0}/{fusionResult.panel_count} models
                      </Badge>
                    )}
                    {fusionResult.total_latency_ms != null && (
                      <Badge variant="outline" className="font-mono text-[11px]">
                        {Math.round(fusionResult.total_latency_ms)}ms
                      </Badge>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label="Copy synthesized answer"
                      onClick={() => {
                        void navigator.clipboard.writeText(fusionResult.synthesized || '')
                        toast.success('Copied synthesized answer')
                      }}
                    >
                      <Copy className="size-3.5" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                <MarkdownBlock content={fusionResult.synthesized} />
              </CardContent>
            </Card>
          )}

          {!runFusion.isPending && fusionResult?.drafts && fusionResult.drafts.length > 0 && (
            <div className="grid gap-4 md:grid-cols-2">
              {fusionResult.drafts.map((d, i) => (
                <Card key={`${d.model}-${i}`} size="sm">
                  <CardHeader>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <ProviderLogo providerId={d.provider || providerSlugFromModel(d.model)} className="size-5" />
                        <span className="truncate text-xs font-medium">{displayModelName(d.model)}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant="outline"
                          className={cn(
                            'font-mono text-[10px]',
                            d.ok ? 'border-emerald-500/40 text-emerald-500' : 'border-destructive/40 text-destructive',
                          )}
                        >
                          {d.ok ? `${Math.round(d.latency_ms ?? 0)}ms` : 'failed'}
                        </Badge>
                        {d.ok && d.text && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Copy ${d.model} draft`}
                            onClick={() => {
                              void navigator.clipboard.writeText(d.text || '')
                              toast.success('Copied model draft')
                            }}
                          >
                            <Copy className="size-3" />
                          </Button>
                        )}
                      </div>
                    </div>
                  </CardHeader>
                  <CardContent className="max-h-72 overflow-y-auto text-xs">
                    {d.ok ? (
                      <MarkdownBlock content={d.text || ''} />
                    ) : (
                      <p className="text-destructive">{d.error || 'Request failed'}</p>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'free-hub' && (
        <div className="space-y-6">
          {/* Unified Header + Response Cache Controls */}
          <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
            {pageHeader}
            <section className="divide-y divide-border/70">
              <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
                <div>
                  <h2 className="text-sm font-semibold">Exact Response Cache</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">Zero-token instant replay for repeated deterministic prompts.</p>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    checked={Boolean(cacheStats?.enabled)}
                    onCheckedChange={(checked) => configureCache.mutate({ enabled: checked })}
                  />
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={!cacheStats?.entries || clearCache.isPending}
                    onClick={() => clearCache.mutate()}
                  >
                    <Trash2 className="size-3" /> Clear
                  </Button>
                </div>
              </div>
              <div className="grid grid-cols-2 divide-y divide-border/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                <div className="px-6 py-4">
                  <div className="text-[11px] text-muted-foreground">Entries</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {cacheStats?.entries ?? 0} / {cacheStats?.max_entries ?? 500}
                  </div>
                </div>
                <div className="px-6 py-4">
                  <div className="text-[11px] text-muted-foreground">Hit Rate</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {(cacheStats?.hit_rate_pct ?? 0).toFixed(1)}%
                  </div>
                </div>
                <div className="px-6 py-4">
                  <div className="text-[11px] text-muted-foreground">Hits / Misses</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {cacheStats?.hits ?? 0} / {cacheStats?.misses ?? 0}
                  </div>
                </div>
                <div className="px-6 py-4">
                  <div className="text-[11px] text-muted-foreground">Tokens Saved</div>
                  <div className="mt-1 text-lg font-semibold tabular-nums">
                    {formatCompactNumber(cacheStats?.tokens_saved ?? 0)}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* 20 Free-Tier Provider Directory */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {(freeTier?.providers ?? []).map((p) => (
              <Card key={p.provider_id} size="sm" className={cn(p.configured && 'border-emerald-500/35')}>
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ProviderLogo providerId={p.provider_id} name={p.display_name} />
                      <div className="min-w-0">
                        <CardTitle className="truncate text-sm">{p.display_name}</CardTitle>
                        <p className="font-mono text-[11px] text-muted-foreground">{p.rpm_hint}</p>
                      </div>
                    </div>
                    <Badge
                      variant={p.configured ? 'default' : 'outline'}
                      className={cn(p.configured && 'bg-emerald-600 text-white hover:bg-emerald-600')}
                    >
                      {p.configured ? 'Active' : p.keyless ? 'Keyless' : 'Available'}
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col gap-3 text-xs">
                  <p className="text-muted-foreground">{p.highlights}</p>
                  <div className="mt-auto flex items-center justify-between gap-2 border-t pt-3">
                    <span className="font-mono font-medium tabular-nums">~{p.monthly_tokens_millions}M tok/mo</span>
                    <div className="flex items-center gap-1.5">
                      {p.signup_url && (
                        <a
                          href={p.signup_url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex h-7 items-center gap-1 rounded-lg border px-2 hover:bg-muted"
                        >
                          Key <ExternalLink className="size-3" />
                        </a>
                      )}
                      {!p.configured && (
                        <Link to={`/keys?add=${encodeURIComponent(p.provider_id)}`}>
                          <Button size="xs">Connect</Button>
                        </Link>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>

          {/* Quota Forecast */}
          {forecast && forecast.providers.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Exhaustion Forecast</CardTitle>
                <CardDescription>
                  {forecast.low_balance_count > 0
                    ? `${forecast.low_balance_count} provider(s) running low.`
                    : 'All tracked providers within healthy headroom.'}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Provider</TableHead>
                      <TableHead className="text-right">Remaining</TableHead>
                      <TableHead className="text-right">Rate/min</TableHead>
                      <TableHead className="text-right">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {forecast.providers.map((row) => (
                      <TableRow key={row.provider_id}>
                        <TableCell className="font-mono text-xs">{row.provider_id}</TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {row.remaining_pct != null ? `${row.remaining_pct.toFixed(1)}%` : '—'}
                        </TableCell>
                        <TableCell className="text-right font-mono text-xs tabular-nums">
                          {row.rate_per_min != null ? row.rate_per_min.toFixed(1) : '—'}
                        </TableCell>
                        <TableCell className="text-right">
                          <Badge variant={row.low_balance ? 'destructive' : 'outline'}>
                            {row.low_balance ? 'Low' : 'Healthy'}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
          )}
        </div>
      )}
    </div>
  )
}

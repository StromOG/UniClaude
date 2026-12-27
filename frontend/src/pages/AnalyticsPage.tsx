import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { motion } from 'motion/react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  Activity,
  CheckCircle2,
  Coins,
  Cpu,
  Download,
  Gauge,
  KeyRound,
  Radio,
  RefreshCw,
  Route,
  Zap,
} from 'lucide-react'
import {
  apiFetch,
  displayModelName,
  formatCompactNumber,
  formatDuration,
  providerSlugFromModel,
  type CacheStatsResponse,
  type DiagnosticsSummaryResponse,
  type QuotaReportResponse,
  type RoutingHealthResponse,
} from '@/lib/api'
import { usePrefs } from '@/lib/prefs'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PageHeader, ProviderLogo, providerColor } from '@/components/shared'
import { cn } from '@/lib/utils'

type Range = 'daily' | 'monthly'
type ChartMetric = 'requests' | 'tokens'

interface RouteChainEntry {
  rank?: number
  provider_id?: string
  model?: string
  ref?: string
  headroom_pct?: number
  quality_score?: number
}

function AnimatedNumber({
  value,
  format,
  duration = 520,
}: {
  value: number
  format: (n: number) => string
  duration?: number
}) {
  const { prefs } = usePrefs()
  const [display, setDisplay] = useState(value)
  const prevRef = useRef(value)

  useEffect(() => {
    const from = prevRef.current
    const to = value
    if (from === to) return
    if (prefs.motion === 'off') {
      prevRef.current = to
      setDisplay(to)
      return
    }
    let raf = 0
    const start = performance.now()
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      setDisplay(from + (to - from) * eased)
      if (t < 1) {
        raf = requestAnimationFrame(step)
      } else {
        prevRef.current = to
        setDisplay(to)
      }
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [value, duration, prefs.motion])

  return <>{format(display)}</>
}

function RadialGauge({
  pct,
  size = 38,
  strokeWidth = 3.5,
  colorClass = 'text-emerald-500',
}: {
  pct: number
  size?: number
  strokeWidth?: number
  colorClass?: string
}) {
  const clamped = Math.max(0, Math.min(100, pct))
  const r = (size - strokeWidth) / 2
  const circ = 2 * Math.PI * r
  const offset = circ - (clamped / 100) * circ

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        className="text-muted/60"
      />
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke="currentColor"
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circ}
        strokeDashoffset={offset}
        className={cn('transition-[stroke-dashoffset] duration-700 ease-out', colorClass)}
      />
    </svg>
  )
}

export default function AnalyticsPage() {
  const qc = useQueryClient()
  const { prefs } = usePrefs()
  const [range, setRange] = useState<Range>('daily')
  const [metric, setMetric] = useState<ChartMetric>('requests')
  const [liveMode, setLiveMode] = useState(true)

  const refetchMs = liveMode ? 2000 : prefs.autoRefreshSec > 0 ? prefs.autoRefreshSec * 1000 : false

  const { data: quota, dataUpdatedAt } = useQuery<QuotaReportResponse>({
    queryKey: ['quota'],
    queryFn: () => apiFetch('/admin/api/quota'),
    refetchInterval: refetchMs,
  })
  const { data: diag } = useQuery<DiagnosticsSummaryResponse>({
    queryKey: ['diagnostics'],
    queryFn: () => apiFetch('/admin/api/diagnostics/summary'),
    refetchInterval: refetchMs,
  })
  const { data: cache } = useQuery<CacheStatsResponse>({
    queryKey: ['cache-stats'],
    queryFn: () => apiFetch('/admin/api/cache/stats'),
    refetchInterval: refetchMs,
  })
  const { data: routingHealth } = useQuery<RoutingHealthResponse>({
    queryKey: ['routing-health'],
    queryFn: () => apiFetch('/admin/api/routing/health'),
    refetchInterval: refetchMs,
  })

  const sync = useMutation({
    mutationFn: () => apiFetch('/admin/api/quota/sync', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['quota'] })
      void qc.invalidateQueries({ queryKey: ['routing-health'] })
      toast.success('Quota telemetry synced')
    },
  })

  const summary = quota?.summary
  const totalReq = summary?.total_requests ?? 0
  const failedReq = summary?.failed_requests ?? 0
  const successRate = totalReq > 0 ? ((totalReq - failedReq) / totalReq) * 100 : 100
  const headroomPct = summary?.pooled_headroom_pct ?? 100
  const totalTokens = (summary?.total_input_tokens ?? 0) + (summary?.total_output_tokens ?? 0)
  const totalCost = summary?.total_used_usd || summary?.estimated_cost_usd || 0

  const timeline = useMemo(
    () =>
      (range === 'daily' ? quota?.daily : quota?.monthly)?.map((b) => ({
        label: b.label || b.date || b.bucket || '',
        requests: b.requests ?? 0,
        succeeded: Math.max(0, (b.requests ?? 0) - (b.failed_requests ?? 0)),
        failed: b.failed_requests ?? 0,
        tokens: (b.input_tokens ?? 0) + (b.output_tokens ?? 0),
      })) ?? [],
    [range, quota?.daily, quota?.monthly],
  )

  const providerChart = useMemo(
    () =>
      (quota?.providers ?? [])
        .filter((p) => (p.requests ?? 0) > 0 || (p.configured_keys ?? p.key_count ?? 0) > 0)
        .sort((a, b) => (b.requests ?? 0) - (a.requests ?? 0))
        .slice(0, 8)
        .map((p) => ({
          id: p.provider_id,
          name: p.display_name || p.provider_id,
          requests: p.requests ?? 0,
          tokens: (p.input_tokens ?? 0) + (p.output_tokens ?? 0),
          color: providerColor(p.provider_id),
        })),
    [quota?.providers],
  )

  const activeProviders = useMemo(
    () =>
      (quota?.providers ?? [])
        .filter((p) => (p.configured_keys ?? p.key_count ?? 0) > 0 || (p.requests ?? 0) > 0)
        .sort((a, b) => (b.requests ?? 0) - (a.requests ?? 0)),
    [quota?.providers],
  )

  const routeChain = useMemo<RouteChainEntry[]>(() => {
    const raw = (routingHealth?.active_route_chain ?? []) as Array<string | RouteChainEntry>
    return raw.slice(0, 6).map((item, idx) => {
      if (typeof item === 'string') {
        return {
          rank: idx + 1,
          provider_id: providerSlugFromModel(item),
          model: item,
          ref: item,
          headroom_pct: 100,
        }
      }
      return {
        rank: item.rank ?? idx + 1,
        provider_id: item.provider_id || (item.ref ? providerSlugFromModel(item.ref) : ''),
        model: item.model || item.ref || '',
        ref: item.ref || item.model || '',
        headroom_pct: item.headroom_pct ?? 100,
        quality_score: item.quality_score,
      }
    })
  }, [routingHealth?.active_route_chain])

  const exportJson = () => {
    const blob = new Blob(
      [JSON.stringify({ quota, diagnostics: diag, cache, routingHealth }, null, 2)],
      { type: 'application/json' },
    )
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `uni-claude-analytics-${new Date().toISOString().slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  const animateCharts = prefs.motion !== 'off'
  const lastUpdatedText = dataUpdatedAt
    ? new Date(dataUpdatedAt).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
    : '—'

  return (
    <div className="uc-page-enter space-y-6">
      {/* Unified Header + Animated KPI strip */}
      <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
        <PageHeader
          embedded
          title="Analytics & Diagnostics"
          description="Live request throughput, token consumption, provider headroom, and runtime health."
          actions={
            <>
              <button
                type="button"
                onClick={() => setLiveMode((v) => !v)}
                className={cn(
                  'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors',
                  liveMode
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                    : 'border-border bg-background/60 text-muted-foreground hover:text-foreground',
                )}
                title={`Last synced at ${lastUpdatedText}`}
              >
                <span className="relative flex size-2">
                  {liveMode && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={cn(
                      'relative inline-flex size-2 rounded-full',
                      liveMode ? 'bg-emerald-500' : 'bg-muted-foreground/50',
                    )}
                  />
                </span>
                <Radio className="size-3" />
                {liveMode ? 'Live 2s' : 'Paused'}
              </button>
              <SegmentedControl
                value={range}
                onValueChange={setRange}
                options={[
                  { value: 'daily', label: 'Daily' },
                  { value: 'monthly', label: 'Monthly' },
                ]}
                ariaLabel="Timeline range"
              />
              <Button variant="outline" size="sm" onClick={exportJson}>
                <Download className="size-3.5" /> Export
              </Button>
              <Button size="sm" onClick={() => sync.mutate()} disabled={sync.isPending}>
                <RefreshCw className={`size-3.5 ${sync.isPending ? 'animate-spin' : ''}`} />
                Sync
              </Button>
            </>
          }
        />

        <div className="grid grid-cols-1 divide-y divide-border/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
          <div className="px-6 py-4">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Total Requests</span>
              <Activity className="size-3.5 text-primary/80" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
              <AnimatedNumber value={totalReq} format={(n) => formatCompactNumber(Math.round(n))} />
            </div>
            <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
              <span>{failedReq} failed</span>
              <span>·</span>
              <span className="font-mono text-[11px]">updated {lastUpdatedText}</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-6 py-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <CheckCircle2 className="size-3.5 text-emerald-500" />
                <span>Success Rate</span>
              </div>
              <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-emerald-500">
                <AnimatedNumber value={successRate} format={(n) => `${n.toFixed(1)}%`} />
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Headroom <span className="font-medium text-foreground">{headroomPct.toFixed(0)}%</span>
              </div>
            </div>
            <RadialGauge pct={successRate} colorClass="text-emerald-500" />
          </div>

          <div className="px-6 py-4">
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>Total Tokens</span>
              <Coins className="size-3.5 text-primary/80" />
            </div>
            <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
              <AnimatedNumber value={totalTokens} format={(n) => formatCompactNumber(Math.round(n))} />
            </div>
            <div className="mt-1 text-xs text-muted-foreground">
              {formatCompactNumber(cache?.tokens_saved ?? 0)} saved · \${totalCost.toFixed(4)} est.
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 px-6 py-4">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <KeyRound className="size-3.5 text-primary/80" />
                <span>Configured Keys</span>
              </div>
              <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
                <AnimatedNumber value={summary?.configured_keys_total ?? 0} format={(n) => String(Math.round(n))} />
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {diag?.providers_configured ?? 0} providers · Uptime {formatDuration(diag?.uptime_seconds)}
              </div>
            </div>
            <RadialGauge pct={headroomPct} colorClass="text-primary" />
          </div>
        </div>
      </div>

      {/* Smooth Animated Charts */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm">
                {metric === 'requests' ? 'Requests Over Time' : 'Tokens Over Time'}
              </CardTitle>
              <CardDescription>{range === 'daily' ? 'Daily buckets' : 'Monthly buckets'}</CardDescription>
            </div>
            <SegmentedControl
              value={metric}
              onValueChange={setMetric}
              options={[
                { value: 'requests', label: 'Requests' },
                { value: 'tokens', label: 'Tokens' },
              ]}
              ariaLabel="Chart metric"
            />
          </CardHeader>
          <CardContent className="h-64">
            {timeline.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No time-series data yet. Send requests to populate charts.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={timeline}>
                  <defs>
                    <linearGradient id="ucAreaPrimary" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--chart-1)" stopOpacity={0.38} />
                      <stop offset="100%" stopColor="var(--chart-1)" stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="ucAreaFailed" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--destructive)" stopOpacity={0.28} />
                      <stop offset="100%" stopColor="var(--destructive)" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--popover)',
                      border: '1px solid var(--border)',
                      borderRadius: '12px',
                      fontSize: '12px',
                      backdropFilter: 'blur(12px)',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey={metric}
                    stroke="var(--chart-1)"
                    strokeWidth={2.2}
                    fill="url(#ucAreaPrimary)"
                    isAnimationActive={animateCharts}
                    animationDuration={480}
                  />
                  {metric === 'requests' && (
                    <Area
                      type="monotone"
                      dataKey="failed"
                      stroke="var(--destructive)"
                      strokeWidth={1.6}
                      fill="url(#ucAreaFailed)"
                      isAnimationActive={animateCharts}
                      animationDuration={480}
                    />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-sm">Requests by Provider</CardTitle>
            <CardDescription>Top active providers by live request volume</CardDescription>
          </CardHeader>
          <CardContent className="h-64">
            {providerChart.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                No provider activity yet.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={providerChart}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: 'var(--popover)',
                      border: '1px solid var(--border)',
                      borderRadius: '12px',
                      fontSize: '12px',
                      backdropFilter: 'blur(12px)',
                    }}
                  />
                  <Bar
                    dataKey="requests"
                    radius={[7, 7, 0, 0]}
                    isAnimationActive={animateCharts}
                    animationDuration={480}
                  >
                    {providerChart.map((entry) => (
                      <Cell key={entry.id} fill={entry.color} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Live Provider Health & Headroom + Active Route Chain */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Gauge className="size-4 text-primary" /> Provider Health & Headroom
            </CardTitle>
            <CardDescription>Real-time per-provider key headroom, request count, and status</CardDescription>
          </CardHeader>
          <CardContent>
            {activeProviders.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                No configured providers yet.
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {activeProviders.slice(0, 8).map((p, idx) => {
                  const pct = Math.max(0, Math.min(100, p.headroom_pct ?? 100))
                  const isHealthy = p.status === 'healthy'
                  return (
                    <motion.div
                      key={p.provider_id}
                      initial={animateCharts ? { opacity: 0, y: 6 } : false}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.22, delay: Math.min(0.24, idx * 0.03) }}
                      className="rounded-xl border border-border/70 bg-muted/20 p-3.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <ProviderLogo providerId={p.provider_id} className="size-5" />
                          <span className="truncate text-xs font-semibold">{p.display_name || p.provider_id}</span>
                        </div>
                        <Badge
                          variant="outline"
                          className={cn(
                            'text-[10px] capitalize',
                            isHealthy
                              ? 'border-emerald-500/40 text-emerald-400'
                              : 'border-amber-500/40 text-amber-400',
                          )}
                        >
                          {p.status || 'healthy'}
                        </Badge>
                      </div>
                      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-muted">
                        <div
                          className="h-full rounded-full transition-[width] duration-700 ease-out"
                          style={{
                            width: `${pct}%`,
                            backgroundColor: providerColor(p.provider_id),
                          }}
                        />
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[11px] text-muted-foreground tabular-nums">
                        <span>{p.requests ?? 0} req · {p.failed_requests ?? 0} fail</span>
                        <span className="font-mono">{pct.toFixed(0)}% headroom</span>
                      </div>
                    </motion.div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Route className="size-4 text-primary" /> Live Failover Chain
            </CardTitle>
            <CardDescription>
              Strategy: <span className="font-medium capitalize text-foreground">{routingHealth?.strategy ?? 'balanced'}</span> · {routingHealth?.max_failover_hops ?? 12} hops max
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {routeChain.length === 0 ? (
              <div className="py-6 text-center text-xs text-muted-foreground">
                No active route chain entries yet.
              </div>
            ) : (
              routeChain.map((item) => (
                <div
                  key={`${item.rank}-${item.ref}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/20 px-3 py-2"
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="w-5 text-center font-mono text-[11px] text-muted-foreground">#{item.rank}</span>
                    {item.provider_id && <ProviderLogo providerId={item.provider_id} className="size-4" />}
                    <span className="truncate font-mono text-xs">{displayModelName(item.ref || item.model || '')}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    {item.quality_score != null && (
                      <Badge variant="outline" className="font-mono text-[10px]">
                        Q {Math.round(item.quality_score)}
                      </Badge>
                    )}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>

      {/* Model Breakdown Table */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Cpu className="size-4" /> Usage by Model
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Model</TableHead>
                <TableHead className="text-right">Requests</TableHead>
                <TableHead className="text-right">Failed</TableHead>
                <TableHead className="text-right">Input</TableHead>
                <TableHead className="text-right">Output</TableHead>
                <TableHead className="text-right">Avg Latency</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(quota?.models ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-6 text-center text-xs text-muted-foreground">
                    No model calls recorded yet.
                  </TableCell>
                </TableRow>
              ) : (
                (quota?.models ?? []).map((m, i) => (
                  <TableRow key={`${m.model}-${i}`}>
                    <TableCell className={prefs.compactTables ? 'py-1.5' : 'py-2.5'}>
                      <div className="flex items-center gap-2">
                        {m.provider_id && <ProviderLogo providerId={m.provider_id} className="size-5" />}
                        <span className="font-mono text-xs">{displayModelName(m.model)}</span>
                      </div>
                    </TableCell>
                    <TableCell className={`text-right font-mono text-xs tabular-nums ${prefs.compactTables ? 'py-1.5' : 'py-2.5'}`}>{m.requests ?? 0}</TableCell>
                    <TableCell className={`text-right font-mono text-xs tabular-nums ${prefs.compactTables ? 'py-1.5' : 'py-2.5'}`}>{m.failed_requests ?? 0}</TableCell>
                    <TableCell className={`text-right font-mono text-xs tabular-nums ${prefs.compactTables ? 'py-1.5' : 'py-2.5'}`}>{formatCompactNumber(m.input_tokens ?? 0)}</TableCell>
                    <TableCell className={`text-right font-mono text-xs tabular-nums ${prefs.compactTables ? 'py-1.5' : 'py-2.5'}`}>{formatCompactNumber(m.output_tokens ?? 0)}</TableCell>
                    <TableCell className={`text-right font-mono text-xs tabular-nums ${prefs.compactTables ? 'py-1.5' : 'py-2.5'}`}>
                      {m.avg_latency_ms != null ? `${Math.round(m.avg_latency_ms)}ms` : '—'}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {/* Runtime Diagnostics */}
      {diag && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <Zap className="size-4" /> Runtime Diagnostics
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-2xl border p-3">
              <div className="text-muted-foreground">Version</div>
              <div className="mt-1 font-mono font-medium">{diag.version}</div>
            </div>
            <div className="rounded-2xl border p-3">
              <div className="text-muted-foreground">PID / Instance</div>
              <div className="mt-1 truncate font-mono font-medium">
                {diag.pid} · {diag.instance_id.slice(0, 8)}
              </div>
            </div>
            <div className="rounded-2xl border p-3">
              <div className="text-muted-foreground">Cached Models</div>
              <div className="mt-1 font-mono font-medium">
                {diag.cached_models_total} across {diag.cached_providers.length} providers
              </div>
            </div>
            <div className="rounded-2xl border p-3">
              <div className="text-muted-foreground">Cache Hit Rate</div>
              <div className="mt-1.5 flex items-center gap-2 font-mono font-medium">
                <Badge variant="outline">{(cache?.hit_rate_pct ?? 0).toFixed(1)}%</Badge>
                <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-[width] duration-700 ease-out"
                    style={{ width: `${Math.min(100, cache?.hit_rate_pct ?? 0)}%` }}
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

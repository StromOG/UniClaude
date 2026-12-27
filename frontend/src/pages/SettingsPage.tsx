import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Database,
  Download,
  Monitor,
  Moon,
  Palette,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Server,
  Sliders,
  Sparkles,
  Sun,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import {
  apiFetch,
  formatCompactNumber,
  waitForRestartAndReload,
  type AdminConfigResponse,
  type BanditWeightsResponse,
  type CacheStatsResponse,
  type ClaudeCommandsInfo,
  type EcosystemSnapshot,
} from '@/lib/api'
import {
  usePrefs,
  type AccentColor,
  type DensityMode,
  type GlassMode,
  type MotionPreset,
  type NamedTheme,
  type RadiusPreset,
  type UiPreferences,
} from '@/lib/prefs'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { MarkdownBlock } from '@/components/shared'
import { GlassSelect } from '@/components/ui/glass-select'
import { cn } from '@/lib/utils'

type Section = 'appearance' | 'smoothness' | 'routing' | 'cache' | 'server' | 'commands'

const SECTIONS: Array<{ id: Section; label: string; icon: typeof Palette }> = [
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'smoothness', label: 'Smoothness', icon: Sparkles },
  { id: 'routing', label: 'Routing', icon: Sliders },
  { id: 'cache', label: 'Cache & Alerts', icon: Database },
  { id: 'server', label: 'Server Config', icon: Server },
  { id: 'commands', label: 'Commands', icon: Terminal },
]

const THEMES: Array<{ id: NamedTheme; label: string; bg: string; card: string }> = [
  { id: 'carbon', label: 'Carbon', bg: '#0c0c0c', card: '#1d1d1d' },
  { id: 'studio', label: 'Studio', bg: '#191919', card: '#282828' },
  { id: 'obsidian', label: 'Obsidian', bg: '#0f0d16', card: '#1f1a30' },
  { id: 'midnight', label: 'Midnight', bg: '#0e1726', card: '#1a2942' },
  { id: 'arctic', label: 'Arctic', bg: '#101d24', card: '#1e333f' },
  { id: 'sepia', label: 'Sepia', bg: '#f4ece0', card: '#fffaf0' },
]

const ACCENTS: Array<{ id: AccentColor; label: string; dot: string }> = [
  { id: 'mono', label: 'Mono', dot: '#e4e4e7' },
  { id: 'emerald', label: 'Emerald', dot: '#10b981' },
  { id: 'violet', label: 'Violet', dot: '#8b5cf6' },
  { id: 'cyan', label: 'Cyan', dot: '#06b6d4' },
  { id: 'amber', label: 'Amber', dot: '#f59e0b' },
  { id: 'rose', label: 'Rose', dot: '#f43f5e' },
]

function SettingRow({
  title,
  description,
  children,
  className,
}: {
  title: string
  description?: string
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn('uc-setting-row flex flex-wrap items-center justify-between gap-4 sm:flex-nowrap', className)}>
      <div className="min-w-0">
        <div className="text-[13px] font-medium text-foreground">{title}</div>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

function SectionHeading({
  title,
  description,
  right,
}: {
  title: string
  description?: string
  right?: ReactNode
}) {
  return (
    <div className="uc-setting-row flex flex-wrap items-center justify-between gap-3 bg-white/[0.015]">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold tracking-tight text-foreground">{title}</h2>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      {right}
    </div>
  )
}

function SliderRow({
  label,
  value,
  min,
  max,
  step,
  display,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  display: string
  onChange: (v: number) => void
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-foreground">{label}</span>
        <span className="font-mono text-muted-foreground tabular-nums">{display}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="uc-slider w-full"
      />
    </div>
  )
}

export default function SettingsPage() {
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { prefs, updatePrefs, resetPrefs } = usePrefs()
  const [section, setSection] = useState<Section>('appearance')
  const [serverDraft, setServerDraft] = useState<Record<string, string>>({})
  const [configSearch, setConfigSearch] = useState('')
  const [cmdInput, setCmdInput] = useState('/uni-status')
  const [cmdOutput, setCmdOutput] = useState('')
  const [justSaved, setJustSaved] = useState(false)
  const savedTimer = useRef<number | null>(null)

  const [weightDraft, setWeightDraft] = useState<{
    reliability: number
    speed: number
    intelligence: number
  } | null>(null)
  const [cacheDraft, setCacheDraft] = useState<{
    max_entries?: number
    ttl_seconds?: number
    max_temperature?: number
  }>({})

  const handleClose = useCallback(() => {
    if (window.history.length > 2) navigate(-1)
    else navigate(prefs.landingPage || '/models/chat')
  }, [navigate, prefs.landingPage])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      handleClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleClose])

  useEffect(() => {
    return () => {
      if (savedTimer.current != null) window.clearTimeout(savedTimer.current)
    }
  }, [])

  const savePref = (patch: Partial<UiPreferences>) => {
    updatePrefs(patch)
    setJustSaved(true)
    if (savedTimer.current != null) window.clearTimeout(savedTimer.current)
    savedTimer.current = window.setTimeout(() => setJustSaved(false), 1400)
  }

  const handleReset = () => {
    resetPrefs()
    setJustSaved(true)
    toast.success('UI defaults restored (Carbon + Cyan)')
    if (savedTimer.current != null) window.clearTimeout(savedTimer.current)
    savedTimer.current = window.setTimeout(() => setJustSaved(false), 1400)
  }

  const { data: cfg } = useQuery<AdminConfigResponse>({
    queryKey: ['config'],
    queryFn: () => apiFetch('/admin/api/config'),
  })
  const { data: weights } = useQuery<BanditWeightsResponse>({
    queryKey: ['bandit-weights'],
    queryFn: () => apiFetch('/admin/api/routing/weights'),
  })
  const { data: cache } = useQuery<CacheStatsResponse>({
    queryKey: ['cache-stats'],
    queryFn: () => apiFetch('/admin/api/cache/stats'),
  })
  const { data: ecosystem } = useQuery<EcosystemSnapshot>({
    queryKey: ['ecosystem'],
    queryFn: () => apiFetch('/admin/api/ecosystem'),
  })
  const { data: cmdInfo } = useQuery<ClaudeCommandsInfo>({
    queryKey: ['claude-commands'],
    queryFn: () => apiFetch('/admin/api/integrations/claude-commands'),
  })

  const activeWeights = weightDraft ?? weights?.weights ?? { reliability: 0.5, speed: 0.25, intelligence: 0.25 }

  const applyServer = useMutation({
    mutationFn: (values: Record<string, string>) =>
      apiFetch('/admin/api/config/apply', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: () => {
      setServerDraft({})
      void qc.invalidateQueries()
      toast.success('Server configuration saved')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const updateWeights = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      apiFetch('/admin/api/routing/weights', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: () => {
      setWeightDraft(null)
      void qc.invalidateQueries({ queryKey: ['bandit-weights'] })
      toast.success('Routing weights updated')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const updateCache = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      apiFetch('/admin/api/cache/configure', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: () => {
      setCacheDraft({})
      void qc.invalidateQueries({ queryKey: ['cache-stats'] })
      toast.success('Cache settings saved')
    },
  })

  const clearCache = useMutation({
    mutationFn: () => apiFetch('/admin/api/cache/clear', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['cache-stats'] })
      toast.success('Response cache cleared')
    },
  })

  const updateEcosystem = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      apiFetch('/admin/api/ecosystem', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['ecosystem'] })
      toast.success('Preferences saved')
    },
  })

  const installCmds = useMutation({
    mutationFn: () => apiFetch('/admin/api/integrations/claude-commands/install', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['claude-commands'] })
      toast.success('Slash commands & MCP installed')
    },
  })

  const uninstallCmds = useMutation({
    mutationFn: () => apiFetch('/admin/api/integrations/claude-commands/uninstall', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['claude-commands'] })
      toast.success('Slash commands removed')
    },
  })

  const runCommand = useMutation({
    mutationFn: (command: string) =>
      apiFetch<{ ok?: boolean; markdown?: string; message?: string }>('/admin/api/commands/execute', {
        method: 'POST',
        body: JSON.stringify({ command, interface: 'panel' }),
      }),
    onSuccess: (res) => {
      setCmdOutput(res.markdown || res.message || JSON.stringify(res, null, 2))
      void qc.invalidateQueries()
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const restartServer = useMutation({
    mutationFn: () => apiFetch('/admin/api/server/restart', { method: 'POST' }),
    onSuccess: () => {
      toast.success('Restarting Uni-Claude…', 'Refreshing automatically once the server is back.')
      void waitForRestartAndReload()
    },
  })

  const stopServer = useMutation({
    mutationFn: () => apiFetch('/admin/api/server/stop', { method: 'POST' }),
    onSettled: () => {
      toast.warning('Stopping Uni-Claude…', 'Closing the desktop window.')
      window.setTimeout(() => {
        try {
          window.close()
        } catch {
          /* ignore */
        }
        try {
          window.open('', '_self')?.close()
        } catch {
          /* ignore */
        }
      }, 250)
    },
  })

  const editableFields = useMemo(() => {
    const q = configSearch.trim().toLowerCase()
    return (cfg?.fields ?? []).filter((f) => {
      if (f.secret || f.type === 'api_key_list') return false
      if (!q) return true
      return (
        f.key.toLowerCase().includes(q) ||
        f.label.toLowerCase().includes(q) ||
        (f.description || '').toLowerCase().includes(q) ||
        f.section.toLowerCase().includes(q)
      )
    })
  }, [cfg?.fields, configSearch])

  const exportBackup = async (includeSecrets: boolean) => {
    try {
      const data = await apiFetch(`/admin/api/config/export?include_secrets=${includeSecrets ? 'true' : 'false'}`)
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `uni-claude-config-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success(includeSecrets ? 'Exported full backup' : 'Exported config (secrets omitted)')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const importBackup = async (file: File) => {
    try {
      const parsed = JSON.parse(await file.text()) as { values?: Record<string, string> }
      const values = parsed.values ?? (parsed as Record<string, string>)
      await apiFetch('/admin/api/config/import', { method: 'POST', body: JSON.stringify({ values }) })
      void qc.invalidateQueries()
      toast.success('Config imported cleanly')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Invalid backup JSON')
    }
  }

  return (
    <div className="uc-page-enter">
      <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
        {/* Clean Top Header with Saved Badge, Reset, and Close Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <h1 className="text-lg font-semibold tracking-tight text-foreground">Settings</h1>
              <span
                className={cn(
                  'inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-400 transition-opacity duration-200',
                  justSaved ? 'opacity-100' : 'opacity-0 pointer-events-none',
                )}
              >
                <Check className="size-2.5" /> Saved
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Customize appearance, motion, routing, cache, and server configuration. Changes save instantly.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button variant="outline" size="sm" onClick={handleReset}>
              <RotateCcw className="size-3.5" /> Reset
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              onClick={handleClose}
              aria-label="Close settings"
              title="Close settings (Esc)"
              className="border border-border/70 hover:bg-white/10"
            >
              <X className="size-4" />
            </Button>
          </div>
        </div>

        {/* Sleek Horizontal-on-Mobile / Slim-Rail-on-Desktop Body */}
        <div className="grid divide-y divide-border/70 lg:grid-cols-[204px_1fr] lg:divide-x lg:divide-y-0">
          <nav className="flex gap-1 overflow-x-auto p-2.5 lg:flex-col lg:gap-0.5 lg:overflow-visible lg:p-3">
            {SECTIONS.map((s) => {
              const Icon = s.icon
              const active = section === s.id
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSection(s.id)}
                  className={cn(
                    'flex shrink-0 items-center gap-2.5 rounded-lg px-3 py-2 text-left text-[13px] font-medium transition-[background-color,color,transform] duration-[var(--uc-duration-fast)] ease-[var(--uc-ease,ease)] active:scale-[0.98]',
                    active
                      ? 'bg-white/[0.1] text-foreground shadow-xs'
                      : 'text-muted-foreground hover:bg-white/[0.045] hover:text-foreground',
                  )}
                >
                  <Icon className={cn('size-4 shrink-0', active ? 'text-primary' : 'text-muted-foreground')} />
                  <span className="truncate">{s.label}</span>
                </button>
              )
            })}
          </nav>

          <div key={section} className="uc-tab-enter min-w-0 divide-y divide-border/70">
            {/* ── APPEARANCE ──────────────────────────────────────────────────── */}
            {section === 'appearance' && (
              <>
                <SectionHeading
                  title="Theme & Color"
                  description="Default is Carbon + Cyan. All changes apply live and persist across restarts."
                />

                <SettingRow title="Color Mode" description="Switch between dark, light, or follow Windows.">
                  <div className="inline-flex gap-1 rounded-xl border border-border/70 p-1">
                    {[
                      { id: 'dark', label: 'Dark', icon: Moon },
                      { id: 'light', label: 'Light', icon: Sun },
                      { id: 'system', label: 'System', icon: Monitor },
                    ].map((item) => {
                      const Icon = item.icon
                      const active = prefs.mode === item.id
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => savePref({ mode: item.id as 'dark' | 'light' | 'system' })}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-[background-color,color,transform] duration-[var(--uc-duration-fast)] active:scale-[0.97]',
                            active ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-white/[0.06] hover:text-foreground',
                          )}
                        >
                          <Icon className="size-3.5" />
                          {item.label}
                        </button>
                      )
                    })}
                  </div>
                </SettingRow>

                <div className="uc-setting-row space-y-2.5">
                  <div className="text-[13px] font-medium text-foreground">Surface Theme</div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {THEMES.map((t) => {
                      const active = prefs.theme === t.id
                      return (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => savePref({ theme: t.id })}
                          className={cn(
                            'flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left text-xs font-medium transition-[border-color,background-color,transform] duration-[var(--uc-duration-fast)] active:scale-[0.98]',
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border/70 text-muted-foreground hover:border-foreground/25 hover:bg-white/[0.04] hover:text-foreground',
                          )}
                        >
                          <span
                            className="flex size-6 shrink-0 items-center justify-center rounded-md border border-white/15"
                            style={{ backgroundColor: t.bg }}
                          >
                            <span className="size-2.5 rounded-[3px] border border-white/25" style={{ backgroundColor: t.card }} />
                          </span>
                          <span>{t.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="uc-setting-row space-y-2.5">
                  <div className="text-[13px] font-medium text-foreground">Accent Color</div>
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {ACCENTS.map((a) => {
                      const active = prefs.accent === a.id
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => savePref({ accent: a.id })}
                          className={cn(
                            'flex items-center justify-center gap-2 rounded-xl border px-2 py-2 text-xs font-medium transition-[border-color,background-color,transform] duration-[var(--uc-duration-fast)] active:scale-[0.97]',
                            active
                              ? 'border-primary bg-primary/10 text-foreground'
                              : 'border-border/70 text-muted-foreground hover:border-foreground/25 hover:bg-white/[0.04] hover:text-foreground',
                          )}
                        >
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: a.dot }} />
                          <span>{a.label}</span>
                        </button>
                      )
                    })}
                  </div>
                </div>

                <SectionHeading
                  title="Glass Surface"
                  description="Choose optical backdrop rendering across every page."
                />

                <SettingRow title="Surface Material" description="Frosted blur, liquid refraction, or solid flat.">
                  <SegmentedControl
                    value={prefs.glassMode}
                    onValueChange={(v) => savePref({ glassMode: v as GlassMode, glass: v !== 'off' })}
                    options={[
                      { value: 'off', label: 'Off' },
                      { value: 'frosted', label: 'Frosted' },
                      { value: 'liquid', label: 'Liquid' },
                    ]}
                    ariaLabel="Glass surface mode"
                  />
                </SettingRow>

                {prefs.glassMode !== 'off' && (
                  <div className="uc-setting-row">
                    <SliderRow
                      label="Blur Strength"
                      value={prefs.glassBlur}
                      min={6}
                      max={40}
                      step={2}
                      display={`${prefs.glassBlur}px`}
                      onChange={(v) => savePref({ glassBlur: v })}
                    />
                  </div>
                )}

                <SectionHeading
                  title="Typography & Geometry"
                  description="Spacing density, corner rounding, text scale, and contrast."
                />

                <SettingRow title="Density" description="Adjust vertical spacing rhythm independently of font size.">
                  <SegmentedControl
                    value={prefs.density}
                    onValueChange={(v) => savePref({ density: v as DensityMode })}
                    options={[
                      { value: 'compact', label: 'Compact' },
                      { value: 'comfortable', label: 'Default' },
                      { value: 'spacious', label: 'Roomy' },
                    ]}
                    ariaLabel="Density"
                  />
                </SettingRow>

                <SettingRow title="Corner Radius" description="Control card, dialog, and input rounding.">
                  <SegmentedControl
                    value={prefs.radius}
                    onValueChange={(v) => savePref({ radius: v as RadiusPreset })}
                    options={[
                      { value: 'sharp', label: 'Sharp' },
                      { value: 'rounded', label: 'Rounded' },
                      { value: 'pill', label: 'Soft' },
                    ]}
                    ariaLabel="Corner radius"
                  />
                </SettingRow>

                <div className="uc-setting-row">
                  <SliderRow
                    label="Font Scale"
                    value={prefs.fontScale}
                    min={90}
                    max={115}
                    step={5}
                    display={`${prefs.fontScale}%`}
                    onChange={(v) => savePref({ fontScale: v })}
                  />
                </div>

                <SettingRow
                  title="High Contrast Mode"
                  description="Boost muted label brightness and hairline border clarity."
                >
                  <Switch
                    checked={prefs.highContrast}
                    onCheckedChange={(checked) => savePref({ highContrast: checked })}
                  />
                </SettingRow>

                <SectionHeading
                  title="FluxLines Background"
                  description="Live WebGL2 shader synced to your active theme and accent."
                  right={
                    <Switch
                      checked={prefs.fluxEnabled}
                      onCheckedChange={(checked) => savePref({ fluxEnabled: checked })}
                    />
                  }
                />

                {prefs.fluxEnabled && (
                  <>
                    <SettingRow title="Flow Direction" description="Direction the energy lines drift.">
                      <SegmentedControl
                        value={prefs.fluxFlow}
                        onValueChange={(v) => savePref({ fluxFlow: v as 'up' | 'down' | 'left' | 'right' })}
                        options={[
                          { value: 'down', label: 'Down' },
                          { value: 'up', label: 'Up' },
                          { value: 'left', label: 'Left' },
                          { value: 'right', label: 'Right' },
                        ]}
                        ariaLabel="FluxLines flow direction"
                      />
                    </SettingRow>

                    <div className="uc-setting-row grid gap-5 sm:grid-cols-2">
                      <SliderRow
                        label="Opacity"
                        value={prefs.fluxOpacity}
                        min={0.05}
                        max={1}
                        step={0.05}
                        display={`${Math.round(prefs.fluxOpacity * 100)}%`}
                        onChange={(v) => savePref({ fluxOpacity: v })}
                      />
                      <SliderRow
                        label="Speed"
                        value={prefs.fluxSpeed}
                        min={0.05}
                        max={1.5}
                        step={0.05}
                        display={`${prefs.fluxSpeed.toFixed(2)}x`}
                        onChange={(v) => savePref({ fluxSpeed: v })}
                      />
                      <SliderRow
                        label="Scale"
                        value={prefs.fluxScale}
                        min={0.6}
                        max={3}
                        step={0.1}
                        display={prefs.fluxScale.toFixed(1)}
                        onChange={(v) => savePref({ fluxScale: v })}
                      />
                      <SliderRow
                        label="Turbulence"
                        value={prefs.fluxTurbulence}
                        min={0.1}
                        max={2}
                        step={0.1}
                        display={prefs.fluxTurbulence.toFixed(1)}
                        onChange={(v) => savePref({ fluxTurbulence: v })}
                      />
                      <SliderRow
                        label="Glow"
                        value={prefs.fluxGlow}
                        min={0.4}
                        max={3.5}
                        step={0.1}
                        display={prefs.fluxGlow.toFixed(1)}
                        onChange={(v) => savePref({ fluxGlow: v })}
                      />
                    </div>

                    <SettingRow title="Mouse Magnet" description="Lines gently bend toward your cursor.">
                      <Switch
                        checked={prefs.fluxMouseInteraction}
                        onCheckedChange={(checked) => savePref({ fluxMouseInteraction: checked })}
                      />
                    </SettingRow>

                    <SettingRow title="Click Swirl" description="Clicking ripples a swirl through the shader.">
                      <Switch
                        checked={prefs.fluxClickSwirl}
                        onCheckedChange={(checked) => savePref({ fluxClickSwirl: checked })}
                      />
                    </SettingRow>
                  </>
                )}
              </>
            )}

            {/* ── SMOOTHNESS ──────────────────────────────────────────────────── */}
            {section === 'smoothness' && (
              <>
                <SectionHeading
                  title="Smoothness & Behavior"
                  description="Tune motion timing, background polling, tables, and startup route."
                />

                <SettingRow title="Animation Speed" description="Instant pauses FluxLines and eliminates transitions.">
                  <SegmentedControl
                    value={prefs.motion}
                    onValueChange={(v) => savePref({ motion: v as MotionPreset })}
                    options={[
                      { value: 'smooth', label: 'Smooth' },
                      { value: 'snappy', label: 'Snappy' },
                      { value: 'off', label: 'Instant' },
                    ]}
                    ariaLabel="Animation speed"
                  />
                </SettingRow>

                <SettingRow title="Live Auto-Refresh" description="How often status, quota, and routing telemetry poll.">
                  <SegmentedControl
                    value={String(prefs.autoRefreshSec)}
                    onValueChange={(v) => savePref({ autoRefreshSec: Number(v) })}
                    options={[
                      { value: '5', label: '5s' },
                      { value: '15', label: '15s' },
                      { value: '30', label: '30s' },
                      { value: '60', label: '60s' },
                      { value: '0', label: 'Paused' },
                    ]}
                    ariaLabel="Refresh interval"
                  />
                </SettingRow>

                <SettingRow
                  title="Quota Headroom Pill in Navbar"
                  description="Show live server state and pooled quota percentage in the top bar."
                >
                  <Switch
                    checked={prefs.showQuotaPillInNav}
                    onCheckedChange={(checked) => savePref({ showQuotaPillInNav: checked })}
                  />
                </SettingRow>

                <SettingRow
                  title="Compact Data Tables"
                  description="Tighter row height on Models and Analytics tables."
                >
                  <Switch
                    checked={prefs.compactTables}
                    onCheckedChange={(checked) => savePref({ compactTables: checked })}
                  />
                </SettingRow>

                <SettingRow
                  title="Default Landing Page"
                  description="Route opened automatically when you launch Uni-Claude Studio."
                >
                  <GlassSelect
                    value={prefs.landingPage}
                    onChange={(v) => savePref({ landingPage: v })}
                    align="right"
                    className="w-52"
                    options={[
                      { value: '/models/chat', label: 'Models & Routing' },
                      { value: '/playground', label: 'Playground' },
                      { value: '/keys', label: 'Keys & Providers' },
                      { value: '/agents', label: 'Agents & Auto-Start' },
                      { value: '/code', label: 'Code Sessions' },
                      { value: '/analytics', label: 'Analytics & Diagnostics' },
                      { value: '/logs', label: 'Live Logs' },
                    ]}
                  />
                </SettingRow>
              </>
            )}

            {/* ── ROUTING ─────────────────────────────────────────────────────── */}
            {section === 'routing' && (
              <>
                <SectionHeading
                  title="Bandit Routing & Scoring"
                  description="Fine-tune how Uni-Claude ranks providers and models on every request."
                  right={
                    <Button
                      size="sm"
                      disabled={!weightDraft || updateWeights.isPending}
                      onClick={() => weightDraft && updateWeights.mutate({ weights: weightDraft, preset: 'custom' })}
                    >
                      <Save className="size-3.5" /> Save Weights
                    </Button>
                  }
                />

                <SettingRow title="Strategy Preset" description="Apply a tuned weight profile instantly.">
                  <SegmentedControl
                    value={weights?.preset || 'balanced'}
                    onValueChange={(p) => updateWeights.mutate({ preset: p })}
                    options={Object.keys(weights?.presets ?? { balanced: {}, smartest: {}, fastest: {}, reliable: {} }).map((p) => ({
                      value: p,
                      label: p.charAt(0).toUpperCase() + p.slice(1),
                    }))}
                    ariaLabel="Routing strategy preset"
                  />
                </SettingRow>

                <div className="uc-setting-row space-y-5">
                  {(['reliability', 'speed', 'intelligence'] as const).map((key) => (
                    <SliderRow
                      key={key}
                      label={key.charAt(0).toUpperCase() + key.slice(1)}
                      value={Math.round((activeWeights[key] ?? 0) * 100)}
                      min={0}
                      max={100}
                      step={5}
                      display={`${Math.round((activeWeights[key] ?? 0) * 100)}%`}
                      onChange={(pct) => setWeightDraft({ ...activeWeights, [key]: pct / 100 })}
                    />
                  ))}
                </div>

                <SettingRow
                  title="Peak-Hours Reliability Shift"
                  description={`Favor uptime during busy hours (${weights?.peak_hours.start_hour ?? 18}:00–${weights?.peak_hours.end_hour ?? 6}:00 UTC).`}
                >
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
                </SettingRow>
              </>
            )}

            {/* ── CACHE & ALERTS ──────────────────────────────────────────────── */}
            {section === 'cache' && (
              <>
                <SectionHeading
                  title="Exact Response Cache"
                  description="Zero-token instant replay for deterministic repeated requests."
                  right={
                    <Switch
                      checked={Boolean(cache?.enabled)}
                      onCheckedChange={(checked) => updateCache.mutate({ enabled: checked })}
                    />
                  }
                />

                <div className="grid grid-cols-2 divide-y divide-border/70 sm:grid-cols-4 sm:divide-x sm:divide-y-0">
                  <div className="px-6 py-4">
                    <div className="text-[11px] text-muted-foreground">Entries</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{cache?.entries ?? 0}</div>
                  </div>
                  <div className="px-6 py-4">
                    <div className="text-[11px] text-muted-foreground">Hit Rate</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{(cache?.hit_rate_pct ?? 0).toFixed(1)}%</div>
                  </div>
                  <div className="px-6 py-4">
                    <div className="text-[11px] text-muted-foreground">Hits</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{cache?.hits ?? 0}</div>
                  </div>
                  <div className="px-6 py-4">
                    <div className="text-[11px] text-muted-foreground">Tokens Saved</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums">{formatCompactNumber(cache?.tokens_saved ?? 0)}</div>
                  </div>
                </div>

                <div className="uc-setting-row space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-foreground">Max Entries</label>
                      <Input
                        type="number"
                        value={cacheDraft.max_entries ?? cache?.max_entries ?? 500}
                        onChange={(e) => setCacheDraft((d) => ({ ...d, max_entries: Number(e.target.value) }))}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-foreground">TTL (seconds)</label>
                      <Input
                        type="number"
                        value={cacheDraft.ttl_seconds ?? cache?.ttl_seconds ?? 3600}
                        onChange={(e) => setCacheDraft((d) => ({ ...d, ttl_seconds: Number(e.target.value) }))}
                        className="font-mono text-xs"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label className="text-xs font-medium text-foreground">Max Temperature</label>
                      <Input
                        type="number"
                        step="0.1"
                        value={cacheDraft.max_temperature ?? cache?.max_temperature ?? 1}
                        onChange={(e) => setCacheDraft((d) => ({ ...d, max_temperature: Number(e.target.value) }))}
                        className="font-mono text-xs"
                      />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={Object.keys(cacheDraft).length === 0 || updateCache.isPending}
                      onClick={() => updateCache.mutate(cacheDraft)}
                    >
                      <Save className="size-3.5" /> Save Policy
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => clearCache.mutate()} disabled={clearCache.isPending}>
                      <Trash2 className="size-3.5" /> Clear Cache
                    </Button>
                  </div>
                </div>

                <SectionHeading
                  title="Quota Alerts"
                  description="Warn before pooled API key headroom drops too low."
                  right={
                    <Switch
                      checked={Boolean(ecosystem?.alerts_enabled)}
                      onCheckedChange={(checked) => updateEcosystem.mutate({ alerts_enabled: checked })}
                    />
                  }
                />

                <SettingRow title="Low Quota Threshold" description="Trigger warning below this remaining percentage.">
                  <SegmentedControl
                    value={String(ecosystem?.low_quota_threshold_pct ?? 20)}
                    onValueChange={(v) => updateEcosystem.mutate({ low_quota_threshold_pct: Number(v) })}
                    options={[
                      { value: '10', label: '10%' },
                      { value: '20', label: '20%' },
                      { value: '30', label: '30%' },
                      { value: '50', label: '50%' },
                    ]}
                    ariaLabel="Low quota threshold"
                  />
                </SettingRow>
              </>
            )}

            {/* ── SERVER CONFIG ───────────────────────────────────────────────── */}
            {section === 'server' && (
              <>
                <SectionHeading
                  title="Server Configuration"
                  description={`${editableFields.length} editable runtime fields.`}
                  right={
                    <Button
                      size="sm"
                      disabled={Object.keys(serverDraft).length === 0 || applyServer.isPending}
                      onClick={() => applyServer.mutate(serverDraft)}
                    >
                      <Save className="size-3.5" /> Save ({Object.keys(serverDraft).length})
                    </Button>
                  }
                />

                <div className="uc-setting-row py-3">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={configSearch}
                      onChange={(e) => setConfigSearch(e.target.value)}
                      placeholder="Filter by key, label, section, or description…"
                      className="pl-9"
                    />
                  </div>
                </div>

                <div className="max-h-[58vh] divide-y divide-border/60 overflow-y-auto">
                  {editableFields.map((field) => {
                    const isBool = field.type === 'boolean' || field.value === true || field.value === false
                    const scalarVal =
                      typeof field.value === 'string' || typeof field.value === 'number' || typeof field.value === 'boolean'
                        ? String(field.value)
                        : ''
                    const current = serverDraft[field.key] ?? scalarVal
                    return (
                      <div key={field.key} className="flex flex-wrap items-center justify-between gap-4 px-6 py-3.5 sm:flex-nowrap">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-[13px] font-medium text-foreground">{field.label}</span>
                            <Badge variant="outline" className="font-mono text-[10px]">{field.section}</Badge>
                          </div>
                          {field.description && (
                            <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{field.description}</p>
                          )}
                        </div>
                        <div className="w-full shrink-0 sm:w-56 sm:text-right">
                          {isBool ? (
                            <div className="flex sm:justify-end">
                              <Switch
                                checked={current === 'true'}
                                onCheckedChange={(checked) =>
                                  setServerDraft((prev) => ({ ...prev, [field.key]: checked ? 'true' : 'false' }))
                                }
                              />
                            </div>
                          ) : (
                            <Input
                              value={current}
                              onChange={(e) => setServerDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                              className="font-mono text-xs"
                            />
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}

            {/* ── COMMANDS & BACKUP ───────────────────────────────────────────── */}
            {section === 'commands' && (
              <>
                <SectionHeading
                  title="Native Slash Commands & MCP"
                  description={
                    cmdInfo
                      ? `${cmdInfo.installed_count}/${cmdInfo.total_count} installed · Code MCP ${cmdInfo.claude_code_mcp_connected ? 'on' : 'off'} · Desktop MCP ${cmdInfo.claude_desktop_mcp_connected ? 'on' : 'off'}`
                      : 'Checking status…'
                  }
                  right={
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => installCmds.mutate()} disabled={installCmds.isPending}>
                        Install / Repair
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => uninstallCmds.mutate()} disabled={uninstallCmds.isPending}>
                        Remove
                      </Button>
                    </div>
                  }
                />

                <div className="uc-setting-row space-y-3">
                  <div className="flex gap-2">
                    <Input
                      value={cmdInput}
                      onChange={(e) => setCmdInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && cmdInput.trim()) runCommand.mutate(cmdInput.trim())
                      }}
                      placeholder="/uni-status, /uni-quota, /uni-free, /uni-cache on…"
                      className="font-mono text-xs"
                    />
                    <Button size="sm" disabled={!cmdInput.trim() || runCommand.isPending} onClick={() => runCommand.mutate(cmdInput.trim())}>
                      Run
                    </Button>
                  </div>
                  {cmdOutput && (
                    <div className="max-h-64 overflow-y-auto rounded-xl border border-border/70 bg-background/40 p-4 text-xs">
                      <MarkdownBlock content={cmdOutput} />
                    </div>
                  )}
                </div>

                <SectionHeading
                  title="Backup, Restore & Power"
                  description="Export/import Uni-Claude settings or restart/stop the daemon."
                />

                <div className="uc-setting-row flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="sm" onClick={() => void exportBackup(false)}>
                    <Download className="size-3.5" /> Export (Safe)
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void exportBackup(true)}>
                    <Download className="size-3.5" /> Export With Secrets
                  </Button>
                  <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background/40 px-3 text-xs font-medium hover:bg-muted">
                    <Upload className="size-3.5" /> Import JSON
                    <input
                      type="file"
                      accept="application/json"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0]
                        if (f) void importBackup(f)
                        e.target.value = ''
                      }}
                    />
                  </label>
                  <div className="flex-1" />
                  <Button variant="outline" size="sm" onClick={() => restartServer.mutate()} disabled={restartServer.isPending}>
                    <RefreshCw className="size-3.5" /> Restart
                  </Button>
                  <Button variant="destructive" size="sm" onClick={() => stopServer.mutate()} disabled={stopServer.isPending}>
                    <Power className="size-3.5" /> Stop
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

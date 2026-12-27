import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, Monitor, Moon, RefreshCw, RotateCcw, Server, Sun, Terminal, Upload } from 'lucide-react'
import { apiFetch, type AdminConfigResponse, type ClaudeCommandsInfo } from '@/lib/api'
import {
  usePrefs,
  type AccentColor,
  type DensityMode,
  type MotionPreset,
  type NamedTheme,
  type RadiusPreset,
} from '@/lib/prefs'
import { toast } from '@/lib/toast'
import { Button } from '@/components/ui/button'
import { Dialog, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

const THEMES: Array<{ id: NamedTheme; label: string; swatch: string }> = [
  { id: 'studio', label: 'Studio', swatch: '#222222' },
  { id: 'obsidian', label: 'Obsidian', swatch: '#14121b' },
  { id: 'midnight', label: 'Midnight', swatch: '#111b2e' },
  { id: 'carbon', label: 'Carbon', swatch: '#0e0e0e' },
  { id: 'arctic', label: 'Arctic', swatch: '#14222c' },
  { id: 'sepia', label: 'Sepia', swatch: '#f3ebd8' },
]

const ACCENTS: Array<{ id: AccentColor; label: string; dot: string }> = [
  { id: 'mono', label: 'Mono', dot: '#a1a1aa' },
  { id: 'emerald', label: 'Emerald', dot: '#10b981' },
  { id: 'violet', label: 'Violet', dot: '#8b5cf6' },
  { id: 'cyan', label: 'Cyan', dot: '#06b6d4' },
  { id: 'amber', label: 'Amber', dot: '#f59e0b' },
  { id: 'rose', label: 'Rose', dot: '#f43f5e' },
]

type Tab = 'appearance' | 'smoothness' | 'server' | 'backup'

export function SettingsDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const qc = useQueryClient()
  const { prefs, updatePrefs, resetPrefs } = usePrefs()
  const [tab, setTab] = useState<Tab>('appearance')
  const [serverDraft, setServerDraft] = useState<Record<string, string>>({})

  const { data: cfg } = useQuery<AdminConfigResponse>({
    queryKey: ['config'],
    queryFn: () => apiFetch('/admin/api/config'),
    enabled: open,
  })
  const { data: cmdInfo } = useQuery<ClaudeCommandsInfo>({
    queryKey: ['claude-commands'],
    queryFn: () => apiFetch('/admin/api/integrations/claude-commands'),
    enabled: open,
  })

  const tuningKeys = [
    'HTTP_READ_TIMEOUT',
    'HTTP_CONNECT_TIMEOUT',
    'PROVIDER_MAX_CONCURRENCY',
    'PROVIDER_RATE_LIMIT',
    'PROVIDER_RATE_WINDOW',
    'SMART_ROUTING_STRATEGY',
    'SMART_AUTO_KEY_ROTATION',
    'SMART_CROSS_PROVIDER_FAILOVER',
    'PREEMPTIVE_HEADROOM_PCT',
    'PORT',
  ]
  const tuningFields = (cfg?.fields ?? []).filter((f) => tuningKeys.includes(f.key))

  const applyServer = useMutation({
    mutationFn: (values: Record<string, string>) =>
      apiFetch('/admin/api/config/apply', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: () => {
      setServerDraft({})
      void qc.invalidateQueries()
      toast.success('Server settings saved')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const restartServer = useMutation({
    mutationFn: () => apiFetch('/admin/api/server/restart', { method: 'POST' }),
    onSuccess: () => toast.success('Restarting server…'),
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const installCmds = useMutation({
    mutationFn: () => apiFetch('/admin/api/integrations/claude-commands/install', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['claude-commands'] })
      toast.success('Slash commands & MCP installed')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const exportBackup = async () => {
    try {
      const data = await apiFetch('/admin/api/config/export?include_secrets=false')
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `uni-claude-config-${new Date().toISOString().slice(0, 10)}.json`
      a.click()
      URL.revokeObjectURL(url)
      toast.success('Config exported (secrets omitted)')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const importBackup = async (file: File) => {
    try {
      const text = await file.text()
      const parsed = JSON.parse(text) as { values?: Record<string, string> }
      const values = parsed.values ?? (parsed as Record<string, string>)
      await apiFetch('/admin/api/config/import', {
        method: 'POST',
        body: JSON.stringify({ values }),
      })
      void qc.invalidateQueries()
      toast.success('Config imported cleanly')
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Invalid backup JSON')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-2xl overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4">
          <div>
            <DialogTitle className="text-base font-semibold">Settings & Customization</DialogTitle>
            <p className="text-xs text-muted-foreground">Tune Uni-Claude look, smoothness, and runtime engine.</p>
          </div>
          <SegmentedControl
            value={tab}
            onValueChange={setTab}
            options={[
              { value: 'appearance', label: 'Appearance' },
              { value: 'smoothness', label: 'Smoothness' },
              { value: 'server', label: 'Server' },
              { value: 'backup', label: 'Backup' },
            ]}
            ariaLabel="Settings tabs"
          />
        </div>

        <div className="max-h-[68vh] space-y-5 overflow-y-auto p-5 text-sm">
          {tab === 'appearance' && (
            <>
              <section className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Color Mode</div>
                <div className="grid grid-cols-3 gap-2">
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
                        onClick={() => updatePrefs({ mode: item.id as 'dark' | 'light' | 'system' })}
                        className={cn(
                          'flex items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-xs font-medium transition-colors',
                          active ? 'border-primary bg-primary/10 text-foreground' : 'hover:bg-muted',
                        )}
                      >
                        <Icon className="size-3.5" />
                        {item.label}
                      </button>
                    )
                  })}
                </div>
              </section>

              <section className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Surface Theme</div>
                <div className="grid grid-cols-3 gap-2">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => updatePrefs({ theme: t.id })}
                      className={cn(
                        'flex items-center gap-2 rounded-2xl border px-3 py-2 text-xs font-medium transition-colors',
                        prefs.theme === t.id ? 'border-primary bg-primary/10' : 'hover:bg-muted',
                      )}
                    >
                      <span className="size-4 rounded-full border" style={{ backgroundColor: t.swatch }} />
                      {t.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Accent Palette</div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {ACCENTS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => updatePrefs({ accent: a.id })}
                      className={cn(
                        'flex flex-col items-center gap-1.5 rounded-2xl border px-2 py-2.5 text-[11px] font-medium transition-colors',
                        prefs.accent === a.id ? 'border-primary bg-primary/10' : 'hover:bg-muted',
                      )}
                    >
                      <span className="size-3.5 rounded-full" style={{ backgroundColor: a.dot }} />
                      {a.label}
                    </button>
                  ))}
                </div>
              </section>

              <div className="grid gap-4 sm:grid-cols-2">
                <section className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">Density</div>
                  <SegmentedControl
                    value={prefs.density}
                    onValueChange={(v) => updatePrefs({ density: v as DensityMode })}
                    options={[
                      { value: 'compact', label: 'Compact' },
                      { value: 'comfortable', label: 'Default' },
                      { value: 'spacious', label: 'Roomy' },
                    ]}
                    ariaLabel="Density"
                    className="w-full"
                  />
                </section>
                <section className="space-y-2">
                  <div className="text-xs font-medium text-muted-foreground">Corner Radius</div>
                  <SegmentedControl
                    value={prefs.radius}
                    onValueChange={(v) => updatePrefs({ radius: v as RadiusPreset })}
                    options={[
                      { value: 'sharp', label: 'Sharp' },
                      { value: 'rounded', label: 'Rounded' },
                      { value: 'pill', label: 'Soft' },
                    ]}
                    ariaLabel="Radius"
                    className="w-full"
                  />
                </section>
              </div>
            </>
          )}

          {tab === 'smoothness' && (
            <div className="space-y-4">
              <section className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Animation Speed</div>
                <SegmentedControl
                  value={prefs.motion}
                  onValueChange={(v) => updatePrefs({ motion: v as MotionPreset })}
                  options={[
                    { value: 'smooth', label: 'Smooth' },
                    { value: 'snappy', label: 'Snappy' },
                    { value: 'off', label: 'Instant (0ms)' },
                  ]}
                  ariaLabel="Motion"
                />
              </section>

              <div className="flex items-center justify-between rounded-2xl border p-3.5">
                <div>
                  <div className="font-medium">Glass Blur Surfaces</div>
                  <p className="text-xs text-muted-foreground">Disable on low-GPU machines for maximum frame smoothness.</p>
                </div>
                <Switch checked={prefs.glass} onCheckedChange={(checked) => updatePrefs({ glass: checked })} />
              </div>

              <div className="flex items-center justify-between rounded-2xl border p-3.5">
                <div>
                  <div className="font-medium">Live Quota Pill in Navbar</div>
                  <p className="text-xs text-muted-foreground">Shows active headroom & status directly in the top bar.</p>
                </div>
                <Switch
                  checked={prefs.showQuotaPillInNav}
                  onCheckedChange={(checked) => updatePrefs({ showQuotaPillInNav: checked })}
                />
              </div>

              <div className="flex items-center justify-between rounded-2xl border p-3.5">
                <div>
                  <div className="font-medium">Compact Data Tables</div>
                  <p className="text-xs text-muted-foreground">Fit more model and analytics rows per viewport.</p>
                </div>
                <Switch
                  checked={prefs.compactTables}
                  onCheckedChange={(checked) => updatePrefs({ compactTables: checked })}
                />
              </div>

              <section className="space-y-2">
                <div className="text-xs font-medium text-muted-foreground">Live Auto-Refresh Interval</div>
                <SegmentedControl
                  value={String(prefs.autoRefreshSec)}
                  onValueChange={(v) => updatePrefs({ autoRefreshSec: Number(v) })}
                  options={[
                    { value: '5', label: '5s' },
                    { value: '15', label: '15s' },
                    { value: '30', label: '30s' },
                    { value: '0', label: 'Paused' },
                  ]}
                  ariaLabel="Refresh interval"
                />
              </section>

              <Button variant="outline" size="sm" onClick={resetPrefs}>
                <RotateCcw className="size-3.5" />
                Reset UI Defaults
              </Button>
            </div>
          )}

          {tab === 'server' && (
            <div className="space-y-3">
              {tuningFields.length === 0 ? (
                <p className="text-xs text-muted-foreground">Loading live configuration…</p>
              ) : (
                <div className="grid gap-3 sm:grid-cols-2">
                  {tuningFields.map((field) => {
                    const fallbackStr =
                      typeof field.value === 'string' || typeof field.value === 'number' || typeof field.value === 'boolean'
                        ? String(field.value)
                        : ''
                    const current = serverDraft[field.key] ?? fallbackStr
                    return (
                      <div key={field.key} className="rounded-2xl border p-3">
                        <label className="text-xs font-medium">{field.label}</label>
                        {field.description && (
                          <p className="mt-0.5 text-[11px] text-muted-foreground">{field.description}</p>
                        )}
                        <Input
                          value={current}
                          onChange={(e) => setServerDraft((prev) => ({ ...prev, [field.key]: e.target.value }))}
                          className="mt-2 font-mono text-xs"
                        />
                      </div>
                    )
                  })}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <Button
                  size="sm"
                  disabled={Object.keys(serverDraft).length === 0 || applyServer.isPending}
                  onClick={() => applyServer.mutate(serverDraft)}
                >
                  <Server className="size-3.5" />
                  {applyServer.isPending ? 'Saving…' : 'Apply Server Changes'}
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={restartServer.isPending}
                  onClick={() => restartServer.mutate()}
                >
                  <RefreshCw className="size-3.5" />
                  Restart Server
                </Button>
              </div>
            </div>
          )}

          {tab === 'backup' && (
            <div className="space-y-4">
              <div className="rounded-2xl border p-4">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium">Claude Native Slash Commands & MCP</div>
                    <p className="text-xs text-muted-foreground">
                      {cmdInfo
                        ? `${cmdInfo.installed_count}/${cmdInfo.total_count} commands installed · Claude Code MCP ${cmdInfo.claude_code_mcp_connected ? 'connected' : 'off'}`
                        : 'Checking installation…'}
                    </p>
                  </div>
                  <Button size="sm" onClick={() => installCmds.mutate()} disabled={installCmds.isPending}>
                    <Terminal className="size-3.5" />
                    {installCmds.isPending ? 'Installing…' : 'Reinstall'}
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" onClick={() => void exportBackup()}>
                  <Download className="size-3.5" />
                  Export Config JSON
                </Button>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted">
                  <Upload className="size-3.5" />
                  Import Backup JSON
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
              </div>
            </div>
          )}
        </div>
      </DialogPopup>
    </Dialog>
  )
}

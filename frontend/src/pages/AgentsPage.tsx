import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  CheckCircle2,
  FolderPlus,
  Play,
  Power,
  RefreshCw,
  Terminal,
  Trash2,
  X,
} from 'lucide-react'
import {
  apiFetch,
  type AdminStatusResponse,
  type AutostartResponse,
  type ClaudeCommandsInfo,
} from '@/lib/api'
import { toast } from '@/lib/toast'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { Switch } from '@/components/ui/switch'
import { CopyButton, MarkdownBlock, PageHeader } from '@/components/shared'
import { cn } from '@/lib/utils'

interface IntegrationCardDef {
  id: string
  name: string
  description: string
  apiPrefix: string
  kind: string
}

const DESKTOP_INTEGRATIONS: IntegrationCardDef[] = [
  { id: 'claude-vscode', name: 'Claude Code (VS Code)', description: 'Route Claude Code extension through Uni-Claude.', apiPrefix: '/admin/api/integrations/claude-vscode', kind: 'Extension' },
  { id: 'claude-desktop', name: 'Claude Desktop', description: 'Connect Claude Desktop app with Uni-Claude MCP.', apiPrefix: '/admin/api/integrations/claude-desktop', kind: 'MCP' },
  { id: 'antigravity', name: 'Antigravity Desktop', description: 'Connect Antigravity Desktop app (separate from IDE) with Uni-Claude models & MCP.', apiPrefix: '/admin/api/integrations/antigravity', kind: 'Desktop' },
  { id: 'vscode-chat', name: 'VS Code Chat', description: 'Register custom models inside VS Code Chat.', apiPrefix: '/admin/api/integrations/vscode-chat', kind: 'Editor' },
  { id: 'codex', name: 'Codex CLI', description: 'Wire OpenAI Codex CLI to the local proxy.', apiPrefix: '/admin/api/integrations/codex', kind: 'CLI' },
  { id: 'jetbrains-acp', name: 'JetBrains ACP', description: 'Configure IntelliJ, PyCharm, and WebStorm ACP.', apiPrefix: '/admin/api/integrations/jetbrains-acp', kind: 'IDE' },
  { id: 'dsh-desktop', name: 'DeepSeek Harness', description: 'Connect DeepSeek Harness Desktop seamlessly.', apiPrefix: '/admin/api/integrations/dsh-desktop', kind: 'Desktop' },
  { id: 'cursor', name: 'Cursor MCP', description: 'Add Uni-Claude MCP server to Cursor settings.', apiPrefix: '/admin/api/integrations/cursor', kind: 'MCP' },
  { id: 'windsurf', name: 'Windsurf MCP', description: 'Add Uni-Claude MCP server to Windsurf IDE.', apiPrefix: '/admin/api/integrations/windsurf', kind: 'MCP' },
]

const QUICK_COMMANDS = [
  '/uni-status',
  '/uni-quota',
  '/uni-models',
  '/uni-free',
  '/uni-cache',
  '/uni-alias list',
  '/uni-doctor',
  '/uni-history',
  '/uni-help',
]

function shortenPath(raw?: string): string {
  if (!raw) return ''
  return raw.replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~').replace(/^\/Users\/[^/]+/, '~').replace(/^\/home\/[^/]+/, '~')
}

function buildCliCommand(id: string, proxyUrl: string, shell: 'launcher' | 'pwsh' | 'bash'): string {
  const ucCmd: Record<string, string> = {
    claude: 'uc-claude',
    codex: 'uc-codex',
    pi: 'uc-pi',
    opencode: 'uc-opencode',
    cline: 'uc-cline',
    hermes: 'uc-hermes',
    dsh: 'uc-dsh',
    grok: 'uc-grok',
    muse: 'uc-muse',
    aider: 'uc-aider',
  }
  if (shell === 'launcher') {
    if (id === 'cursor') return 'uni mcp'
    if (ucCmd[id]) return ucCmd[id]
  }
  if (shell === 'pwsh') {
    if (id === 'claude') {
      return `$env:ANTHROPIC_BASE_URL="${proxyUrl}"; $env:ANTHROPIC_AUTH_TOKEN="unicc"; claude`
    }
    if (id === 'aider') {
      return `$env:OPENAI_API_BASE="${proxyUrl}/v1"; $env:OPENAI_API_KEY="unicc"; aider`
    }
    if (id === 'cursor') return 'uni mcp'
    return `$env:OPENAI_BASE_URL="${proxyUrl}/v1"; $env:OPENAI_API_KEY="unicc"; ${id}`
  }
  if (id === 'claude') return `ANTHROPIC_BASE_URL=${proxyUrl} ANTHROPIC_AUTH_TOKEN=unicc claude`
  if (id === 'aider') return `OPENAI_API_BASE=${proxyUrl}/v1 OPENAI_API_KEY=unicc aider`
  if (id === 'cursor') return 'uni mcp'
  return `OPENAI_BASE_URL=${proxyUrl}/v1 OPENAI_API_KEY=unicc ${id}`
}

function IntegrationCard({ def }: { def: IntegrationCardDef }) {
  const qc = useQueryClient()
  const { data } = useQuery<{
    connected?: boolean
    available?: boolean
    config_path?: string
    paths?: Record<string, string>
    update?: { state?: string; message?: string | null }
  }>({
    queryKey: ['integration', def.id],
    queryFn: () => apiFetch(def.apiPrefix),
  })

  const act = useMutation({
    mutationFn: (action: 'connect' | 'disconnect' | 'refresh') =>
      apiFetch(`${def.apiPrefix}/${action}`, { method: 'POST' }),
    onSuccess: (_res, action) => {
      void qc.invalidateQueries({ queryKey: ['integration', def.id] })
      const past = action === 'connect' ? 'connected' : action === 'disconnect' ? 'disconnected' : 'synced'
      toast.success(`${def.name} ${past}`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const connected = Boolean(data?.connected)
  const rawPath = data?.config_path || (data?.paths ? Object.values(data.paths)[0] : '')
  const shortPath = shortenPath(rawPath)

  return (
    <div
      className={cn(
        'flex flex-col gap-4 border-border/70 p-5 transition-colors duration-150 hover:bg-white/[0.03] sm:border-r lg:border-b [&:nth-child(3n)]:lg:border-r-0 [&:nth-last-child(-n+3)]:lg:border-b-0',
        connected && 'bg-emerald-500/[0.035]',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="truncate text-[14px] font-semibold text-foreground">{def.name}</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{def.description}</p>
        </div>
        <span
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium',
            connected
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : 'border-border/80 bg-white/[0.03] text-muted-foreground',
          )}
        >
          {connected ? (
            <CheckCircle2 className="size-3.5" />
          ) : (
            <span className="size-1.5 rounded-full bg-muted-foreground/60" />
          )}
          {connected ? 'Connected' : 'Ready'}
        </span>
      </div>

      {shortPath && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/30 px-2.5 py-1.5">
          <code className="min-w-0 flex-1 truncate font-mono text-[11px] text-muted-foreground" title={rawPath}>
            {shortPath}
          </code>
          <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            {def.kind}
          </span>
        </div>
      )}

      <div className="mt-auto flex flex-wrap items-center gap-2 pt-0.5">
        {connected ? (
          <>
            <Button
              size="sm"
              variant="outline"
              onClick={() => act.mutate('refresh')}
              disabled={act.isPending}
              className="h-8.5 px-3.5"
            >
              <RefreshCw className={cn('size-3.5', act.isPending && 'animate-spin')} />
              Sync
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => act.mutate('disconnect')}
              disabled={act.isPending}
              className="h-8.5 px-3 text-muted-foreground hover:text-destructive"
            >
              Disconnect
            </Button>
          </>
        ) : (
          <Button
            size="sm"
            onClick={() => act.mutate('connect')}
            disabled={act.isPending}
            className="h-8.5 px-4 font-medium"
          >
            {act.isPending ? 'Connecting…' : 'Connect'}
          </Button>
        )}
      </div>
    </div>
  )
}

export default function AgentsPage() {
  const qc = useQueryClient()
  const [cmdInput, setCmdInput] = useState('/uni-status')
  const [cmdOutput, setCmdOutput] = useState('')
  const [cmdTitle, setCmdTitle] = useState('')
  const [selectedCli, setSelectedCli] = useState('claude')
  const [cliShell, setCliShell] = useState<'launcher' | 'pwsh' | 'bash'>('launcher')

  const { data: status } = useQuery<AdminStatusResponse>({
    queryKey: ['status'],
    queryFn: () => apiFetch('/admin/api/status'),
  })
  const { data: cmdInfo } = useQuery<ClaudeCommandsInfo>({
    queryKey: ['claude-commands'],
    queryFn: () => apiFetch('/admin/api/integrations/claude-commands'),
  })
  const { data: autostart } = useQuery<AutostartResponse>({
    queryKey: ['autostart'],
    queryFn: () => apiFetch('/admin/api/autostart'),
    refetchInterval: 10_000,
  })
  const { data: harnesses } = useQuery<{
    proxy_url: string
    harnesses: Array<{ id?: string; name?: string; command?: string; installed?: boolean; configured?: boolean }>
  }>({
    queryKey: ['harnesses'],
    queryFn: () => apiFetch('/admin/api/integrations/harnesses'),
  })

  const updateAutostart = useMutation({
    mutationFn: (values: Record<string, unknown>) =>
      apiFetch<AutostartResponse>('/admin/api/autostart', { method: 'POST', body: JSON.stringify({ values }) }),
    onSuccess: (next) => {
      qc.setQueryData(['autostart'], next)
      toast.success('Auto-start updated')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const launchMode = useMutation({
    mutationFn: (mode: string) =>
      apiFetch<{ launched?: boolean; already_running?: boolean; detail?: string }>(
        '/admin/api/autostart/launch',
        { method: 'POST', body: JSON.stringify({ mode }) },
      ),
    onSuccess: (res, mode) => {
      void qc.invalidateQueries({ queryKey: ['autostart'] })
      toast.success(res.detail || `Launched UniClaude (${mode})`)
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const installCmds = useMutation({
    mutationFn: () => apiFetch('/admin/api/integrations/claude-commands/install', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['claude-commands'] })
      toast.success('Installed slash commands & MCP')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const uninstallCmds = useMutation({
    mutationFn: () => apiFetch('/admin/api/integrations/claude-commands/uninstall', { method: 'POST' }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['claude-commands'] })
      toast.success('Removed slash commands')
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const runCommand = useMutation({
    mutationFn: (command: string) =>
      apiFetch<{ ok?: boolean; title?: string; markdown?: string; message?: string }>(
        '/admin/api/commands/execute',
        { method: 'POST', body: JSON.stringify({ command, interface: 'panel' }) },
      ),
    onSuccess: (res, command) => {
      setCmdTitle(res.title || command)
      setCmdOutput(res.markdown || res.message || JSON.stringify(res, null, 2))
      void qc.invalidateQueries({ queryKey: ['status'] })
      void qc.invalidateQueries({ queryKey: ['quota'] })
    },
    onError: (e) => toast.error(e instanceof Error ? e.message : String(e)),
  })

  const proxyUrl = harnesses?.proxy_url || `http://127.0.0.1:${status?.port ?? 8082}`
  const cliList = (harnesses?.harnesses ?? []).map((h) => h.id || h.name || '').filter(Boolean)
  const cliOptions = cliList.includes('cursor') ? cliList : [...cliList, 'cursor']
  const cliCommand = buildCliCommand(selectedCli, proxyUrl, cliShell)

  const harnessEntries = Object.entries(autostart?.harnesses ?? {})
  const activeShimCount = harnessEntries.filter(([, on]) => on).length

  return (
    <div className="uc-page-enter space-y-6">
      {/* Unified Top Panel: Header + Slash Commands Console + Silent Auto-Start */}
      <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
        <PageHeader
          embedded
          title="Agents & Auto-Start"
          description="Connect coding agents, execute /uni-* slash commands live, and control silent background auto-start."
          actions={
            <span
              className={cn(
                'inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-xs font-medium',
                autostart?.server_running
                  ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                  : 'border-border bg-white/[0.04] text-muted-foreground',
              )}
            >
              <span
                className={cn(
                  'size-2 rounded-full',
                  autostart?.server_running ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]' : 'bg-muted-foreground/60',
                )}
              />
              {autostart?.server_running ? `Running · PID ${autostart.server_pid}` : 'Stopped'}
            </span>
          }
        />

        {/* Native Slash Commands & Live Console */}
        <section className="space-y-4 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Terminal className="size-4 text-primary" /> Native Claude Slash Commands & MCP
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                {cmdInfo
                  ? `${cmdInfo.installed_count}/${cmdInfo.total_count} commands installed · Code MCP ${cmdInfo.claude_code_mcp_connected ? 'on' : 'off'} · Desktop MCP ${cmdInfo.claude_desktop_mcp_connected ? 'on' : 'off'}`
                  : 'Checking slash commands…'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                onClick={() => installCmds.mutate()}
                disabled={installCmds.isPending}
                className="h-8.5 px-4 font-medium"
              >
                {installCmds.isPending ? 'Installing…' : 'Install / Repair'}
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => uninstallCmds.mutate()}
                disabled={uninstallCmds.isPending}
                className="h-8.5 px-3.5"
              >
                <Trash2 className="size-3.5" /> Remove
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                onClick={() => {
                  setCmdInput(cmd)
                  runCommand.mutate(cmd)
                }}
                className="rounded-lg border border-border/70 bg-white/[0.03] px-2.5 py-1.5 font-mono text-[11px] font-medium text-muted-foreground transition-colors hover:border-primary/40 hover:bg-primary/10 hover:text-foreground"
              >
                {cmd}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <Input
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && cmdInput.trim()) runCommand.mutate(cmdInput.trim())
              }}
              placeholder="Run any slash command (e.g. /uni-status, /uni-model auto, /uni-quota)…"
              className="font-mono text-xs"
            />
            <Button
              size="sm"
              disabled={!cmdInput.trim() || runCommand.isPending}
              onClick={() => runCommand.mutate(cmdInput.trim())}
              className="h-9 px-4 font-medium"
            >
              <Play className="size-3.5" />
              {runCommand.isPending ? 'Running…' : 'Run'}
            </Button>
          </div>

          {cmdOutput && (
            <div className="overflow-hidden rounded-xl border border-border/70 bg-background/40">
              <div className="flex items-center justify-between gap-2 border-b border-border/60 px-4 py-2">
                <span className="font-mono text-[11px] font-semibold text-foreground">{cmdTitle}</span>
                <div className="flex items-center gap-1.5">
                  <CopyButton text={cmdOutput} label="Copy output" />
                  <button
                    type="button"
                    onClick={() => setCmdOutput('')}
                    aria-label="Clear output"
                    className="inline-flex size-7 items-center justify-center rounded-md border border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground"
                  >
                    <X className="size-3.5" />
                  </button>
                </div>
              </div>
              <div className="max-h-72 overflow-y-auto p-4 text-xs">
                <MarkdownBlock content={cmdOutput} />
              </div>
            </div>
          )}
        </section>

        {/* Silent Background & Targeted Auto-Start */}
        <section className="space-y-5 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Power className="size-4 text-primary" /> Silent Background & Targeted Auto-Start
              </h2>
              <p className="mt-1 text-xs text-muted-foreground">
                Run Uni-Claude silently with zero terminal window, start on Windows login, or auto-launch per coding agent.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => launchMode.mutate('silent')} className="h-8.5 px-3.5">
                <Play className="size-3.5" /> Launch Silent
              </Button>
              <Button size="sm" variant="outline" onClick={() => launchMode.mutate('tray')} className="h-8.5 px-3.5">
                <Play className="size-3.5" /> Launch Tray
              </Button>
              <Button size="sm" variant="outline" onClick={() => launchMode.mutate('terminal')} className="h-8.5 px-3.5">
                <Play className="size-3.5" /> Launch Terminal
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-foreground">Background Mode</div>
              <SegmentedControl
                value={autostart?.background_mode || 'silent'}
                onValueChange={(mode) => updateAutostart.mutate({ background_mode: mode })}
                options={[
                  { value: 'silent', label: 'Silent' },
                  { value: 'tray', label: 'System Tray' },
                  { value: 'terminal', label: 'Terminal' },
                ]}
                ariaLabel="Background mode"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={updateAutostart.isPending}
                onClick={() => updateAutostart.mutate({ sync_shims: true })}
                className="h-8.5 px-3.5"
              >
                <RefreshCw className={cn('size-3.5', updateAutostart.isPending && 'animate-spin')} />
                Sync Shims
              </Button>
              <Button
                size="sm"
                variant={autostart?.shims_in_user_path ? 'secondary' : 'default'}
                disabled={updateAutostart.isPending}
                onClick={() =>
                  updateAutostart.mutate(
                    autostart?.shims_in_user_path ? { remove_path: true } : { ensure_path: true },
                  )
                }
                className="h-8.5 px-3.5"
              >
                <FolderPlus className="size-3.5" />
                {autostart?.shims_in_user_path ? 'Shims on PATH ✓' : 'Add Shims to PATH'}
              </Button>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-border/70 bg-background/25 px-4 py-3.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-foreground">Start on Windows Login</div>
                <p className="mt-0.5 truncate text-xs text-muted-foreground" title={autostart?.login_target || ''}>
                  {autostart?.login_entry_configured
                    ? `Active: ${autostart.login_target}`
                    : 'Not registered for auto-login yet'}
                </p>
              </div>
              <Switch
                checked={Boolean(autostart?.autostart_on_login)}
                onCheckedChange={(checked) => updateAutostart.mutate({ autostart_on_login: checked })}
              />
            </label>

            <label className="flex cursor-pointer items-center justify-between gap-4 rounded-xl border border-border/70 bg-background/25 px-4 py-3.5">
              <div>
                <div className="text-[13px] font-medium text-foreground">Zero-Token /uni-* Fast-Path</div>
                <p className="mt-0.5 text-xs text-muted-foreground">Intercept slash commands locally without API spend</p>
              </div>
              <Switch
                checked={Boolean(autostart?.proxy_inline_commands)}
                onCheckedChange={(checked) => updateAutostart.mutate({ proxy_inline_commands: checked })}
              />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <Badge variant={autostart?.login_entry_configured ? 'default' : 'outline'} className="font-mono">
              Login Registry: {autostart?.login_entry_configured ? 'Registered' : 'Off'}
            </Badge>
            <Badge variant={autostart?.pythonw_available ? 'secondary' : 'outline'} className="font-mono">
              pythonw: {autostart?.pythonw_available ? 'Available' : 'Missing'}
            </Badge>
            <Badge variant={autostart?.vbs_ready ? 'secondary' : 'outline'} className="font-mono">
              Silent VBS: {autostart?.vbs_ready ? 'Ready' : 'Off'}
            </Badge>
            <Badge variant={autostart?.shims_in_user_path ? 'secondary' : 'outline'} className="font-mono">
              User PATH: {autostart?.shims_in_user_path ? 'Active' : 'Missing'}
            </Badge>
            <Badge variant="outline" className="font-mono">
              Active Shims: {(autostart?.installed_shims ?? []).length}
            </Badge>
          </div>

          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-foreground">
                Targeted Agent Auto-Start Shims
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                {activeShimCount} / {harnessEntries.length} enabled · green dot = CLI installed
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {harnessEntries.map(([name, enabled]) => {
                const binPath = autostart?.harness_bins?.[name]
                const installed = Boolean(binPath)
                return (
                  <button
                    key={name}
                    type="button"
                    disabled={updateAutostart.isPending}
                    title={binPath ? `Installed: ${binPath}` : `${name} binary not detected on PATH`}
                    onClick={() =>
                      updateAutostart.mutate({
                        harnesses: { [name]: !enabled },
                      })
                    }
                    className={cn(
                      'flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 font-mono text-xs font-medium transition-[border-color,background-color,color,transform] duration-150 active:scale-[0.97]',
                      enabled
                        ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-400'
                        : 'border-border/70 bg-background/25 text-muted-foreground hover:border-foreground/25 hover:bg-white/[0.04] hover:text-foreground',
                    )}
                  >
                    <span className="flex items-center gap-1.5 truncate">
                      <span
                        className={cn(
                          'size-1.5 shrink-0 rounded-full',
                          installed
                            ? 'bg-emerald-400'
                            : enabled
                              ? 'bg-amber-400'
                              : 'bg-muted-foreground/40',
                        )}
                      />
                      {name}
                    </span>
                    <span className="text-[10px] opacity-80">{enabled ? 'ON' : 'OFF'}</span>
                  </button>
                )
              })}
            </div>
            {autostart?.shims_dir && (
              <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/30 px-3.5 py-2.5">
                <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                  {autostart.shims_dir}
                </code>
                <CopyButton text={autostart.shims_dir} label="Copy shims path" />
              </div>
            )}
          </div>
        </section>
      </div>

      {/* Unified Editor & Desktop Integrations (9 real working integrations) + CLI Quickstart */}
      <div data-glass-surface className="overflow-hidden rounded-2xl border border-border divide-y divide-border/70">
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-foreground">
              Editor & Desktop Integrations
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {DESKTOP_INTEGRATIONS.length} real local integrations — writes clean config files without overwriting your existing setup.
            </p>
          </div>
        </div>

        <div className="grid divide-y divide-border/70 sm:grid-cols-2 sm:divide-y-0 lg:grid-cols-3">
          {DESKTOP_INTEGRATIONS.map((def) => (
            <IntegrationCard key={def.id} def={def} />
          ))}
        </div>

        <div className="space-y-3 px-6 py-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-foreground">CLI Agent Quickstart</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Select any CLI agent to generate its live Uni-Claude launch command.
              </p>
            </div>
            <SegmentedControl
              value={cliShell}
              onValueChange={setCliShell}
              options={[
                { value: 'launcher', label: 'Launcher' },
                { value: 'pwsh', label: 'PowerShell' },
                { value: 'bash', label: 'Bash' },
              ]}
              ariaLabel="Shell format"
            />
          </div>
          <div className="flex flex-wrap gap-1.5">
            {cliOptions.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedCli(id)}
                className={cn(
                  'rounded-lg border px-3 py-1.5 font-mono text-xs font-medium transition-colors',
                  selectedCli === id
                    ? 'border-primary bg-primary/15 text-foreground'
                    : 'border-border/70 bg-white/[0.025] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground',
                )}
              >
                {id}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-border/70 bg-background/35 px-4 py-2.5">
            <code className="min-w-0 flex-1 truncate font-mono text-xs text-foreground">
              {cliCommand}
            </code>
            <CopyButton text={cliCommand} label="Copy command" />
          </div>
        </div>
      </div>
    </div>
  )
}

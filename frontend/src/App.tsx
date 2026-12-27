import { Component, Suspense, lazy, useEffect, useState, type ReactNode } from 'react'
import {
  BrowserRouter,
  Link,
  NavLink,
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query'
import {
  ChevronDown,
  Menu,
  Moon,
  Power,
  RefreshCw,
  Search,
  Settings,
  Sun,
} from 'lucide-react'
import { RESTART_FLAG_KEY, apiFetch, waitForRestartAndReload, type AdminStatusResponse, type QuotaReportResponse } from '@/lib/api'
import { PrefsProvider, usePrefs, type AccentColor, type NamedTheme } from '@/lib/prefs'
import { FluxLines } from '@/components/ui/flux-lines'
import { GlassRefractionDefs } from '@/components/ui/glass-surface'
import { toast } from '@/lib/toast'
import { Button, buttonVariants } from '@/components/ui/button'
import { Dialog, DialogPopup, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { CommandPalette } from '@/components/command-palette'
import { SettingsDialog } from '@/components/settings-dialog'
import { Toaster } from '@/components/shared'
import { cn } from '@/lib/utils'

const ModelsPage = lazy(() => import('@/pages/ModelsPage'))
const PlaygroundPage = lazy(() => import('@/pages/PlaygroundPage'))
const KeysPage = lazy(() => import('@/pages/KeysPage'))
const AgentsPage = lazy(() => import('@/pages/AgentsPage'))
const CodeSessionsPage = lazy(() => import('@/pages/CodeSessionsPage'))
const ObsidianPage = lazy(() => import('@/pages/ObsidianPage'))
const AnalyticsPage = lazy(() => import('@/pages/AnalyticsPage'))
const LogsPage = lazy(() => import('@/pages/LogsPage'))
const SettingsPage = lazy(() => import('@/pages/SettingsPage'))

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 20_000, retry: 1 },
  },
})

const FULL_BLEED_ROUTES = new Set(['/playground', '/code'])

class ErrorBoundary extends Component<
  { children: ReactNode },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  render() {
    if (this.state.error) {
      return (
        <div className="mx-auto max-w-lg py-16 text-center">
          <h2 className="text-lg font-semibold">Something went wrong</h2>
          <p className="mt-1 font-mono text-xs text-muted-foreground">{this.state.error.message}</p>
          <Button className="mt-4" size="sm" onClick={() => this.setState({ error: null })}>
            Try again
          </Button>
        </div>
      )
    }
    return this.props.children
  }
}

function NavItem({ to, children }: { to: string; children: ReactNode }) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'relative px-1 py-4 text-sm transition-colors',
          isActive
            ? 'text-foreground after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-foreground'
            : 'text-muted-foreground hover:text-foreground',
        )
      }
    >
      {children}
    </NavLink>
  )
}

function Navbar({
  onOpenPalette,
}: {
  onOpenPalette: () => void
  onOpenSettings?: () => void
}) {
  const navigate = useNavigate()
  const { prefs, isDark, updatePrefs } = usePrefs()

  const { data: status } = useQuery<AdminStatusResponse>({
    queryKey: ['status'],
    queryFn: () => apiFetch('/admin/api/status'),
    refetchInterval: prefs.autoRefreshSec > 0 ? prefs.autoRefreshSec * 1000 : false,
  })
  const { data: quota } = useQuery<QuotaReportResponse>({
    queryKey: ['quota'],
    queryFn: () => apiFetch('/admin/api/quota'),
    refetchInterval: prefs.autoRefreshSec > 0 ? Math.max(15_000, prefs.autoRefreshSec * 1000) : false,
    enabled: prefs.showQuotaPillInNav,
  })

  const headroom = quota?.summary?.pooled_headroom_pct
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform)
  const [restarting, setRestarting] = useState(false)
  const [stopConfirmOpen, setStopConfirmOpen] = useState(false)
  const [stopping, setStopping] = useState(false)

  useEffect(() => {
    try {
      const flag = localStorage.getItem(RESTART_FLAG_KEY)
      if (!flag) return
      localStorage.removeItem(RESTART_FLAG_KEY)
      const ageMs = Date.now() - Number(flag)
      if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 60_000) {
        const timer = window.setTimeout(() => {
          toast.success('Uni-Claude restarted', 'Server is live and refreshed.')
        }, 250)
        return () => window.clearTimeout(timer)
      }
    } catch {
      /* ignore */
    }
  }, [])

  const closeAppWindow = () => {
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
  }

  const handleRestart = async () => {
    setStopConfirmOpen(false)
    setRestarting(true)
    try {
      const res = await apiFetch<{ instance_id?: string }>('/admin/api/server/restart', { method: 'POST' })
      void waitForRestartAndReload(res?.instance_id)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
      setRestarting(false)
    }
  }

  const handleStop = async () => {
    setStopping(true)
    setStopConfirmOpen(false)
    try {
      await apiFetch('/admin/api/server/stop', { method: 'POST' })
    } catch {
      // Server drops the connection immediately while exiting.
    } finally {
      setStopping(false)
      closeAppWindow()
    }
  }

  return (
    <header
      data-glass-surface
      className="sticky top-0 z-40 border-b bg-background/80 backdrop-blur"
    >
      <div className="mx-auto flex max-w-6xl items-center px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-2.5 transition-opacity hover:opacity-80">
          <img src="/admin/uc-logo.png?v=2" alt="Uni-Claude" className="size-7 rounded-lg object-cover ring-1 ring-white/10" />
          <span className="text-sm font-semibold tracking-tight">Uni-Claude</span>
        </Link>

        <nav className="ms-8 hidden items-center gap-5 md:flex">
          <div className="flex items-center gap-0.5">
            <NavItem to="/models/chat">Models</NavItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Models menu"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronDown className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-44">
                <DropdownMenuItem onClick={() => navigate('/models/chat')}>Models & Routing</DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/models/fusion')}>Fusion Playground</DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/models/free-hub')}>Free Hub</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <NavItem to="/playground">Playground</NavItem>
          <NavItem to="/keys">Keys</NavItem>
          <NavItem to="/agents">Agents</NavItem>
          <NavItem to="/code">Code</NavItem>
          <NavItem to="/obsidian">Vault</NavItem>

          <div className="flex items-center gap-0.5">
            <NavItem to="/analytics">Analytics</NavItem>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Analytics menu"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:text-foreground"
              >
                <ChevronDown className="size-3.5" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-40">
                <DropdownMenuItem onClick={() => navigate('/analytics')}>Analytics</DropdownMenuItem>
                <DropdownMenuItem onClick={() => navigate('/logs')}>Live Logs</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </nav>

        <div className="ms-auto hidden items-center gap-1.5 md:flex">
          {prefs.showQuotaPillInNav && (
            <button
              type="button"
              onClick={() => navigate('/analytics')}
              className="inline-flex items-center gap-1.5 rounded-full border bg-card px-2.5 py-1 text-[11px] font-medium tabular-nums transition-colors hover:bg-muted"
              title="Server status & pooled quota headroom"
            >
              <span
                className={cn(
                  'size-1.5 rounded-full',
                  status?.status === 'running' ? 'bg-emerald-500' : 'bg-amber-500',
                )}
              />
              {headroom != null ? `${Math.round(headroom)}%` : status?.status === 'running' ? 'Live' : '…'}
            </button>
          )}
          <button
            type="button"
            onClick={onOpenPalette}
            aria-label="Open command palette"
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            <Search className="size-3.5" />
            <kbd className="text-[10px] text-muted-foreground">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
          </button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Toggle color mode"
            onClick={() => updatePrefs({ mode: isDark ? 'light' : 'dark' })}
          >
            {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Open settings" title="Settings" onClick={() => navigate('/settings')}>
            <Settings className="size-4" />
          </Button>
          <span className="mx-0.5 h-4 w-px bg-border/80" aria-hidden="true" />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Restart app"
            title="Restart Uni-Claude"
            disabled={restarting}
            onClick={() => void handleRestart()}
          >
            <RefreshCw className={cn('size-4', restarting && 'animate-spin text-primary')} />
          </Button>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Stop app"
            title="Stop Uni-Claude"
            onClick={() => setStopConfirmOpen(true)}
            className="text-muted-foreground hover:bg-destructive/15 hover:text-destructive"
          >
            <Power className="size-4" />
          </Button>
        </div>

        <div className="ms-auto flex items-center gap-1 md:hidden">
          <Button variant="ghost" size="icon-sm" onClick={onOpenPalette} aria-label="Search">
            <Search className="size-4" />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger className={buttonVariants({ variant: 'ghost', size: 'icon-sm' })} aria-label="Menu">
              <Menu className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48">
              <DropdownMenuItem onClick={() => navigate('/models/chat')}>Models & Routing</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/models/fusion')}>Fusion</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/models/free-hub')}>Free Hub</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/playground')}>Playground</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/keys')}>Keys & Providers</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/agents')}>Agents & Auto-Start</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/code')}>Code Sessions</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/obsidian')}>Obsidian Vault</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/analytics')}>Analytics</DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/logs')}>Live Logs</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <Settings /> Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => void handleRestart()}>
                <RefreshCw /> Restart App
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setStopConfirmOpen(true)} className="text-destructive focus:text-destructive">
                <Power /> Stop App
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <Dialog open={stopConfirmOpen} onOpenChange={setStopConfirmOpen}>
        <DialogPopup className="max-w-md rounded-2xl border border-border bg-card p-6 shadow-2xl">
          <div className="flex items-start gap-4">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/15 text-destructive shadow-[0_0_24px_-4px_rgba(239,68,68,0.45)]">
              <Power className="size-5" />
            </div>
            <div className="min-w-0">
              <DialogTitle className="text-base font-semibold tracking-tight text-foreground">
                Stop Uni-Claude?
              </DialogTitle>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                This gracefully shuts down the local proxy server and closes the desktop window.
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
            <Button
              variant="outline"
              size="sm"
              disabled={stopping || restarting}
              onClick={() => void handleRestart()}
              className="h-9 px-3.5"
            >
              <RefreshCw className={cn('size-3.5', restarting && 'animate-spin')} />
              Restart Instead
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" onClick={() => setStopConfirmOpen(false)} disabled={stopping} className="h-9 px-3.5">
                Cancel
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={() => void handleStop()}
                disabled={stopping}
                className="h-9 bg-red-600 px-4 font-semibold text-white hover:bg-red-500"
              >
                <Power className="size-3.5" />
                {stopping ? 'Stopping…' : 'Stop App'}
              </Button>
            </div>
          </div>
        </DialogPopup>
      </Dialog>

      {(restarting || stopping) && (
        <div className="fixed inset-0 z-[99998] flex items-center justify-center bg-background/80 p-6 backdrop-blur-md transition-opacity duration-300">
          <div className="w-full max-w-xs rounded-2xl border border-primary/30 bg-card p-6 text-center shadow-[0_24px_64px_rgba(0,0,0,0.65)]">
            <div className={cn(
              'mx-auto flex size-12 items-center justify-center rounded-2xl border',
              stopping
                ? 'border-destructive/35 bg-destructive/15 text-destructive'
                : 'border-primary/35 bg-primary/15 text-primary',
            )}>
              {stopping ? (
                <Power className="size-5 animate-pulse" />
              ) : (
                <RefreshCw className="size-5 animate-spin" />
              )}
            </div>
            <h2 className="mt-4 text-sm font-semibold text-foreground">
              {stopping ? 'Shutting down UniClaude…' : 'Restarting UniClaude…'}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {stopping
                ? 'Closing proxy connections cleanly and exiting this window.'
                : 'Waiting for the server to come back online. Auto-refreshing now.'}
            </p>
            <div className="mx-auto mt-4 h-1 w-36 overflow-hidden rounded-full bg-white/10">
              <div className={cn(
                'h-full w-1/2 animate-pulse rounded-full',
                stopping ? 'bg-destructive' : 'bg-primary',
              )} />
            </div>
          </div>
        </div>
      )}
    </header>
  )
}

const FLUX_PALETTES: Record<AccentColor, string[]> = {
  mono: ['#e4e4e7', '#a1a1aa', '#ffffff'],
  emerald: ['#10b981', '#34d399', '#059669'],
  violet: ['#8b5cf6', '#a78bfa', '#6366f1'],
  cyan: ['#06b6d4', '#22d3ee', '#38bdf8'],
  amber: ['#f59e0b', '#fbbf24', '#d97706'],
  rose: ['#f43f5e', '#fb7185', '#e11d48'],
}

const FLUX_THEME_BG: Record<NamedTheme, string> = {
  carbon: '#0f0f0f',
  studio: '#1c1c1c',
  obsidian: '#12101a',
  midnight: '#111b2d',
  arctic: '#122028',
  sepia: '#f4ece0',
}

function Shell({ children }: { children: ReactNode }) {
  const location = useLocation()
  const fullBleed = FULL_BLEED_ROUTES.has(location.pathname)
  const { prefs, isDark } = usePrefs()
  const [fluxReady, setFluxReady] = useState(false)
  useEffect(() => {
    // Defer WebGL2 shader initialization until after first frame so startup feels instant.
    const id = window.setTimeout(() => setFluxReady(true), 120)
    return () => window.clearTimeout(id)
  }, [])
  const fluxColors =
    prefs.accent === 'mono' && prefs.theme === 'obsidian'
      ? ['#c4b5fd', '#e4e4e7', '#818cf8']
      : prefs.accent === 'mono' && prefs.theme === 'midnight'
        ? ['#93c5fd', '#e2e8f0', '#60a5fa']
        : prefs.accent === 'mono' && prefs.theme === 'arctic'
          ? ['#67e8f9', '#e2e8f0', '#38bdf8']
          : FLUX_PALETTES[prefs.accent] ?? FLUX_PALETTES.rose
  return (
    <div className={cn('relative flex flex-col bg-background', fullBleed ? 'h-dvh overflow-hidden' : 'min-h-screen')}>
      <GlassRefractionDefs
        id="uc-glass-refract"
        borderRadius={16}
        blur={Math.max(4, Math.round(prefs.glassBlur * 0.55))}
        displace={Math.max(0.4, prefs.glassBlur * 0.04)}
        distortionScale={-120}
        redOffset={0}
        greenOffset={8}
        blueOffset={16}
      />
      {prefs.fluxEnabled && fluxReady && (
        <div
          className="pointer-events-none fixed inset-0 z-0 opacity-0 transition-opacity duration-700 ease-out"
          style={{ contain: 'strict', transform: 'translateZ(0)', opacity: 1 }}
        >
          <FluxLines
            colors={fluxColors}
            lightMode={!isDark}
            transparent
            backgroundColor={isDark ? FLUX_THEME_BG[prefs.theme] ?? '#0f0f0f' : '#f8f8f8'}
            opacity={prefs.fluxOpacity}
            speed={prefs.fluxSpeed}
            scale={prefs.fluxScale}
            turbulence={prefs.fluxTurbulence}
            glow={prefs.fluxGlow}
            flowDirection={prefs.fluxFlow}
            mouseInteraction={prefs.fluxMouseInteraction}
            clickSwirl={prefs.fluxClickSwirl}
            paused={prefs.motion === 'off'}
          />
        </div>
      )}
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">{children}</div>
    </div>
  )
}

function MainContainer({ children }: { children: ReactNode }) {
  const location = useLocation()
  const fullBleed = FULL_BLEED_ROUTES.has(location.pathname)
  return (
    <main className={fullBleed ? 'flex min-h-0 flex-1 flex-col' : 'mx-auto w-full max-w-6xl px-5 py-8 sm:px-8'}>
      <ErrorBoundary key={location.pathname}>
        <Suspense fallback={<div className="min-h-[40vh]" />}>{children}</Suspense>
      </ErrorBoundary>
    </main>
  )
}

function LandingRedirect() {
  const { prefs } = usePrefs()
  const target = prefs.landingPage && prefs.landingPage.startsWith('/') ? prefs.landingPage : '/models/chat'
  return <Navigate to={target} replace />
}

export default function App() {
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)

  return (
    <QueryClientProvider client={queryClient}>
      <PrefsProvider>
        <BrowserRouter basename="/admin">
          <Shell>
            <Navbar
              onOpenPalette={() => setPaletteOpen(true)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
            <MainContainer>
              <Routes>
                <Route path="/" element={<LandingRedirect />} />
                <Route path="/overview" element={<LandingRedirect />} />
                <Route path="/model_config" element={<Navigate to="/models/chat" replace />} />
                <Route path="/models" element={<Navigate to="/models/chat" replace />} />
                <Route path="/models/chat" element={<ModelsPage initialTab="chat" />} />
                <Route path="/models/fusion" element={<ModelsPage initialTab="fusion" />} />
                <Route path="/models/free-hub" element={<ModelsPage initialTab="free-hub" />} />
                <Route path="/free_hub" element={<ModelsPage initialTab="free-hub" />} />
                <Route path="/playground" element={<PlaygroundPage />} />
                <Route path="/keys" element={<KeysPage />} />
                <Route path="/quota" element={<AnalyticsPage />} />
                <Route path="/agents" element={<AgentsPage />} />
                <Route path="/integrations" element={<AgentsPage />} />
                <Route path="/autostart" element={<AgentsPage />} />
                <Route path="/code" element={<CodeSessionsPage />} />
                <Route path="/code/:sessionId" element={<CodeSessionsPage />} />
                <Route path="/obsidian" element={<ObsidianPage />} />
                <Route path="/vault" element={<Navigate to="/obsidian" replace />} />
                <Route path="/analytics" element={<AnalyticsPage />} />
                <Route path="/diagnostics" element={<AnalyticsPage />} />
                <Route path="/logs" element={<LogsPage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/appearance" element={<Navigate to="/settings" replace />} />
                <Route path="*" element={<Navigate to="/models/chat" replace />} />
              </Routes>
            </MainContainer>
            <CommandPalette
              open={paletteOpen}
              onOpenChange={setPaletteOpen}
              onOpenSettings={() => setSettingsOpen(true)}
            />
            <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
            <Toaster />
          </Shell>
        </BrowserRouter>
      </PrefsProvider>
    </QueryClientProvider>
  )
}

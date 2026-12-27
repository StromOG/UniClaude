import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  Activity,
  Bot,
  Code2,
  Cpu,
  KeyRound,
  Layers,
  MessageSquare,
  Moon,
  Palette,
  RefreshCw,
  ScrollText,
  Search,
  Settings,
  Sparkles,
  Sun,
  Terminal,
  Zap,
} from 'lucide-react'
import { apiFetch } from '@/lib/api'
import { usePrefs, type AccentColor } from '@/lib/prefs'
import { toast } from '@/lib/toast'
import { Dialog, DialogPopup } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

interface PaletteItem {
  id: string
  group: string
  label: string
  hint?: string
  icon: typeof Search
  action: () => void | Promise<void>
}

export function CommandPalette({
  open,
  onOpenChange,
  onOpenSettings,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenSettings: () => void
}) {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const { isDark, updatePrefs } = usePrefs()
  const [query, setQuery] = useState('')
  const [activeIdx, setActiveIdx] = useState(0)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onOpenChange])

  useEffect(() => {
    if (open) {
      setQuery('')
      setActiveIdx(0)
    }
  }, [open])

  const runSlash = async (command: string) => {
    try {
      const res = await apiFetch<{ ok?: boolean; markdown?: string; message?: string }>(
        '/admin/api/commands/execute',
        { method: 'POST', body: JSON.stringify({ command, interface: 'panel' }) },
      )
      toast.success(res.ok ? `Executed ${command}` : res.message || `Ran ${command}`)
      void qc.invalidateQueries()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e))
    }
  }

  const items = useMemo<PaletteItem[]>(() => {
    const accents: AccentColor[] = ['mono', 'emerald', 'violet', 'cyan', 'amber', 'rose']
    return [
      { id: 'nav-models', group: 'Navigate', label: 'Models & Routing', hint: '/models/chat', icon: Cpu, action: () => navigate('/models/chat') },
      { id: 'nav-fusion', group: 'Navigate', label: 'Fusion Playground', hint: '/models/fusion', icon: Layers, action: () => navigate('/models/fusion') },
      { id: 'nav-free', group: 'Navigate', label: 'Free Hub & Token Pool', hint: '/models/free-hub', icon: Sparkles, action: () => navigate('/models/free-hub') },
      { id: 'nav-playground', group: 'Navigate', label: 'Chat Playground', hint: '/playground', icon: MessageSquare, action: () => navigate('/playground') },
      { id: 'nav-keys', group: 'Navigate', label: 'Keys & Providers', hint: '/keys', icon: KeyRound, action: () => navigate('/keys') },
      { id: 'nav-agents', group: 'Navigate', label: 'Agents & Auto-Start', hint: '/agents', icon: Bot, action: () => navigate('/agents') },
      { id: 'nav-code', group: 'Navigate', label: 'Code Sessions', hint: '/code', icon: Code2, action: () => navigate('/code') },
      { id: 'nav-analytics', group: 'Navigate', label: 'Analytics & Quota', hint: '/analytics', icon: Activity, action: () => navigate('/analytics') },
      { id: 'nav-logs', group: 'Navigate', label: 'Live Logs', hint: '/logs', icon: ScrollText, action: () => navigate('/logs') },
      { id: 'action-settings', group: 'Actions', label: 'Open Settings & Customization', hint: '/settings', icon: Settings, action: () => navigate('/settings') },
      {
        id: 'action-refresh-models',
        group: 'Actions',
        label: 'Refresh Provider Models',
        hint: 'POST /admin/api/models/refresh',
        icon: RefreshCw,
        action: async () => {
          toast.info('Refreshing models…')
          await apiFetch('/admin/api/models/refresh', { method: 'POST' })
          await qc.invalidateQueries({ queryKey: ['models'] })
          toast.success('Models refreshed')
        },
      },
      {
        id: 'action-sync-quota',
        group: 'Actions',
        label: 'Sync All Provider Quotas',
        hint: 'POST /admin/api/quota/sync',
        icon: Zap,
        action: async () => {
          await apiFetch('/admin/api/quota/sync', { method: 'POST' })
          await qc.invalidateQueries({ queryKey: ['quota'] })
          toast.success('Quota synced')
        },
      },
      {
        id: 'action-restart',
        group: 'Actions',
        label: 'Restart Uni-Claude Server',
        hint: 'Graceful reload',
        icon: RefreshCw,
        action: async () => {
          await apiFetch('/admin/api/server/restart', { method: 'POST' })
          toast.success('Server restart requested')
        },
      },
      { id: 'cmd-status', group: 'Slash Commands', label: '/uni-status', hint: 'System & active model', icon: Terminal, action: () => runSlash('/uni-status') },
      { id: 'cmd-quota', group: 'Slash Commands', label: '/uni-quota', hint: 'Pooled quota report', icon: Terminal, action: () => runSlash('/uni-quota') },
      { id: 'cmd-free', group: 'Slash Commands', label: '/uni-free', hint: 'Free-tier stack', icon: Terminal, action: () => runSlash('/uni-free') },
      { id: 'cmd-cache-on', group: 'Slash Commands', label: '/uni-cache on', hint: 'Enable exact response cache', icon: Terminal, action: () => runSlash('/uni-cache on') },
      { id: 'cmd-cache-off', group: 'Slash Commands', label: '/uni-cache off', hint: 'Disable response cache', icon: Terminal, action: () => runSlash('/uni-cache off') },
      { id: 'cmd-fastest', group: 'Slash Commands', label: '/uni-weights fastest', hint: 'Prioritize low latency', icon: Terminal, action: () => runSlash('/uni-weights fastest') },
      { id: 'cmd-smartest', group: 'Slash Commands', label: '/uni-weights smartest', hint: 'Prioritize intelligence', icon: Terminal, action: () => runSlash('/uni-weights smartest') },
      {
        id: 'theme-mode',
        group: 'Appearance',
        label: isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode',
        icon: isDark ? Sun : Moon,
        action: () => updatePrefs({ mode: isDark ? 'light' : 'dark' }),
      },
      ...accents.map((acc) => ({
        id: `accent-${acc}`,
        group: 'Appearance',
        label: `Accent: ${acc[0].toUpperCase()}${acc.slice(1)}`,
        icon: Palette,
        action: () => updatePrefs({ accent: acc }),
      })),
    ]
  }, [isDark, navigate, onOpenSettings, qc, updatePrefs])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return items
    return items.filter(
      (i) =>
        i.label.toLowerCase().includes(q) ||
        i.group.toLowerCase().includes(q) ||
        (i.hint || '').toLowerCase().includes(q),
    )
  }, [items, query])

  const grouped = useMemo(() => {
    const map = new Map<string, PaletteItem[]>()
    for (const item of filtered) {
      const list = map.get(item.group) ?? []
      list.push(item)
      map.set(item.group, list)
    }
    return Array.from(map.entries())
  }, [filtered])

  const execute = (item?: PaletteItem) => {
    if (!item) return
    onOpenChange(false)
    void item.action()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="max-w-xl overflow-hidden p-0">
        <div className="flex items-center gap-2 border-b px-4 py-3">
          <Search className="size-4 text-muted-foreground" />
          <input
            autoFocus
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setActiveIdx(0)
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIdx((i) => Math.min(i + 1, Math.max(0, filtered.length - 1)))
              } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIdx((i) => Math.max(i - 1, 0))
              } else if (e.key === 'Enter') {
                e.preventDefault()
                if (query.trim().startsWith('/uni') || query.trim().startsWith('/u')) {
                  onOpenChange(false)
                  void runSlash(query.trim())
                } else {
                  execute(filtered[activeIdx])
                }
              }
            }}
            placeholder="Search pages, actions, themes, or type /uni-* command…"
            className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="rounded border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">ESC</kbd>
        </div>
        <div className="max-h-96 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <div className="px-3 py-8 text-center text-sm text-muted-foreground">
              {query.trim().startsWith('/') ? (
                <span>Press Enter to run <code className="font-mono text-foreground">{query.trim()}</code></span>
              ) : (
                'No matching actions.'
              )}
            </div>
          ) : (
            grouped.map(([group, list]) => (
              <div key={group} className="mb-2 last:mb-0">
                <div className="px-2.5 py-1 text-[11px] font-medium text-muted-foreground">{group}</div>
                {list.map((item) => {
                  const idx = filtered.indexOf(item)
                  const Icon = item.icon
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onMouseEnter={() => setActiveIdx(idx)}
                      onClick={() => execute(item)}
                      className={cn(
                        'flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-sm transition-colors',
                        idx === activeIdx ? 'bg-accent text-accent-foreground' : 'hover:bg-muted/60',
                      )}
                    >
                      <Icon className="size-4 shrink-0 text-muted-foreground" />
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.hint && (
                        <span className="truncate font-mono text-[11px] text-muted-foreground">{item.hint}</span>
                      )}
                    </button>
                  )
                })}
              </div>
            ))
          )}
        </div>
      </DialogPopup>
    </Dialog>
  )
}
